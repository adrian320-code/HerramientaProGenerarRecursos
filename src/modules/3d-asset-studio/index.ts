import {
  BoxGeometry,
  Color,
  FogExp2,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Quaternion,
  RingGeometry,
  Scene,
  SphereGeometry,
  Vector3
} from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { damp, disposeSceneResources } from "../../core/runtime.js";
import type { RenderTarget } from "../../core/runtime.js";

export type { RenderTarget } from "../../core/runtime.js";

export interface HotspotConfig {
  id: string;
  label: string;
  position: [number, number, number];
}

export interface ProductShowcaseOptions {
  target?: RenderTarget;
  model?: Group | Object3D;
  productColor?: string;
  rimLightColor?: string;
  lightIntensity?: number;
  addReflectiveFloor?: boolean;
  addAmbientFog?: boolean;
  fogColor?: string;
  fogDensity?: number;
  hotspots?: HotspotConfig[];
}

export interface ProductShowcase {
  target: RenderTarget;
  scene: Scene;
  camera: PerspectiveCamera;
  product: Object3D;
  hotspots: HotspotConfig[];
  setRimLightColor(color: string, intensity?: number): void;
  setScrollRotation(progress: number): void;
  focusHotspot(hotspotId: string | null): void;
  update(dt: number): void;
  dispose(): void;
}

export interface HotspotOverlay {
  update(): void;
  dispose(): void;
}

const DEFAULT_HOTSPOTS: HotspotConfig[] = [
  { id: "material", label: "Acabado premium", position: [0.7, 0.35, 0.35] },
  { id: "detail", label: "Diseño compacto", position: [-0.65, -0.2, 0.4] }
];

const GENERAL_CAMERA_POSITION = new Vector3(3.2, 2.2, 4.5);
const GENERAL_LOOK_AT = new Vector3(0, 0, 0);
const CAMERA_DAMPING = 6;
const ROTATION_DAMPING = 8;

function assertHexColor(value: string, name: string): void {
  if (!/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)) {
    throw new TypeError(`${name} must be a hexadecimal color.`);
  }
}

function assertLightIntensity(intensity: number): void {
  if (!Number.isFinite(intensity) || intensity < 0 || intensity > 1000) {
    throw new RangeError("Rim light intensity must be between 0 and 1000.");
  }
}

function addStudioFloor(scene: Scene): void {
  const floor = new Mesh(
    new PlaneGeometry(30, 30),
    new MeshStandardMaterial({ color: "#111827", metalness: 0.18, roughness: 0.68 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.15;
  floor.receiveShadow = true;
  scene.add(floor);

  for (let index = 0; index < 6; index += 1) {
    const innerRadius = 0.8 + index * 0.65;
    const ring = new Mesh(
      new RingGeometry(innerRadius, innerRadius + 0.65, 48, 1),
      new MeshStandardMaterial({
        color: "#2b4667",
        metalness: 0.12,
        roughness: 0.72,
        transparent: true,
        opacity: 0.1 * (1 - index / 7),
        depthWrite: false
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, -1.14 + index * 0.0005, 0);
    scene.add(ring);
  }
}

export function createProductShowcase(options: ProductShowcaseOptions = {}): ProductShowcase {
  const target = options.target ?? "web";
  const lightIntensity = options.lightIntensity ?? 2;
  const productColor = options.productColor ?? "#d9e2f2";
  const rimLightColor = options.rimLightColor ?? "#38bdf8";
  const fogColor = options.fogColor ?? "#111827";
  const fogDensity = options.fogDensity ?? 0.035;
  if (!Number.isFinite(lightIntensity) || lightIntensity < 0 || lightIntensity > 10) {
    throw new RangeError("lightIntensity must be between 0 and 10.");
  }
  if (!Number.isFinite(fogDensity) || fogDensity < 0 || fogDensity > 0.2) {
    throw new RangeError("fogDensity must be between 0 and 0.2.");
  }
  assertHexColor(productColor, "productColor");
  assertHexColor(rimLightColor, "rimLightColor");
  assertHexColor(fogColor, "fogColor");

  const scene = new Scene();
  scene.background = new Color("#111827");
  if (options.addAmbientFog ?? true) scene.fog = new FogExp2(fogColor, fogDensity);

  const camera = new PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.copy(GENERAL_CAMERA_POSITION);
  camera.lookAt(GENERAL_LOOK_AT);

  const fillLight = new PointLight("#ffffff", lightIntensity * 50, 20);
  fillLight.position.set(-3, 3, 2);
  scene.add(fillLight);
  const keyLight = new PointLight("#ffffff", lightIntensity * 70, 20);
  keyLight.position.set(3, 4, 4);
  scene.add(keyLight);

  let rimLightIntensity = lightIntensity * 100;
  const rimLights = [
    new PointLight(rimLightColor, rimLightIntensity, 18),
    new PointLight(rimLightColor, rimLightIntensity * 0.72, 18)
  ];
  rimLights[0]!.position.set(-3, 1.5, -2);
  rimLights[1]!.position.set(3, 0.8, -2.5);
  scene.add(...rimLights);

  const product = options.model ?? new Group();
  if (!options.model) {
    const bodyMaterial = target === "mobile"
      ? new MeshStandardMaterial({ color: productColor, metalness: 0.45, roughness: 0.3 })
      : new MeshPhysicalMaterial({
          color: productColor,
          metalness: 0.55,
          roughness: 0.24,
          clearcoat: 0.7,
          clearcoatRoughness: 0.2
        });
    const body = new Mesh(new BoxGeometry(1.25, 1.7, 0.72), bodyMaterial);
    const sphereSegments = target === "mobile" ? 12 : 32;
    const sphereRings = target === "mobile" ? 8 : 24;
    const cap = new Mesh(
      new SphereGeometry(0.52, sphereSegments, sphereRings),
      new MeshStandardMaterial({ color: productColor, metalness: 0.6, roughness: 0.2 })
    );
    cap.scale.set(1, 0.35, 0.7);
    cap.position.y = 1.02;
    product.add(body, cap);
  }
  scene.add(product);

  if (options.addReflectiveFloor ?? true) addStudioFloor(scene);

  const hotspots = (options.hotspots ?? DEFAULT_HOTSPOTS).map((hotspot) => ({
    ...hotspot,
    position: [...hotspot.position] as [number, number, number]
  }));
  const hotspotAnchors = new Map<string, Object3D>();
  for (const hotspot of hotspots) {
    const anchor = new Object3D();
    anchor.name = `hotspot_${hotspot.id}`;
    anchor.position.fromArray(hotspot.position);
    anchor.userData.hotspot = hotspot;
    product.add(anchor);
    hotspotAnchors.set(hotspot.id, anchor);
  }

  const targetCameraPosition = GENERAL_CAMERA_POSITION.clone();
  const targetLookAt = GENERAL_LOOK_AT.clone();
  const currentLookAt = GENERAL_LOOK_AT.clone();
  const focusOffset = new Vector3(0, 0, 2.2);
  const focusQuaternion = new Quaternion();
  let targetRotation = 0;
  let focusedAnchor: Object3D | null = null;

  const setRimLightColor = (color: string, intensity = rimLightIntensity): void => {
    assertHexColor(color, "rimLightColor");
    assertLightIntensity(intensity);
    rimLightIntensity = intensity;
    for (const light of rimLights) {
      light.color.set(color);
      light.intensity = intensity * (light === rimLights[0] ? 1 : 0.72);
    }
  };

  const setScrollRotation = (progress: number): void => {
    if (!Number.isFinite(progress)) throw new TypeError("progress must be a finite number.");
    targetRotation = Math.min(1, Math.max(0, progress)) * Math.PI * 2;
  };

  const focusHotspot = (hotspotId: string | null): void => {
    if (hotspotId === null) {
      focusedAnchor = null;
      targetCameraPosition.copy(GENERAL_CAMERA_POSITION);
      targetLookAt.copy(GENERAL_LOOK_AT);
      return;
    }

    const anchor = hotspotAnchors.get(hotspotId);
    if (!anchor) throw new RangeError(`Unknown hotspot: ${hotspotId}`);
    focusedAnchor = anchor;
    product.updateWorldMatrix(true, true);
    anchor.getWorldPosition(targetLookAt);
    product.getWorldQuaternion(focusQuaternion);
    focusOffset.set(0, 0, 2.2).applyQuaternion(focusQuaternion);
    targetCameraPosition.copy(targetLookAt).add(focusOffset);
  };

  const update = (dt: number): void => {
    if (!Number.isFinite(dt) || dt < 0) {
      throw new RangeError("dt must be a finite, non-negative number.");
    }
    product.rotation.y = damp(product.rotation.y, targetRotation, ROTATION_DAMPING, dt);

    if (focusedAnchor) {
      product.updateWorldMatrix(true, true);
      focusedAnchor.getWorldPosition(targetLookAt);
      product.getWorldQuaternion(focusQuaternion);
      focusOffset.set(0, 0, 2.2).applyQuaternion(focusQuaternion);
      targetCameraPosition.copy(targetLookAt).add(focusOffset);
    }

    camera.position.set(
      damp(camera.position.x, targetCameraPosition.x, CAMERA_DAMPING, dt),
      damp(camera.position.y, targetCameraPosition.y, CAMERA_DAMPING, dt),
      damp(camera.position.z, targetCameraPosition.z, CAMERA_DAMPING, dt)
    );
    currentLookAt.set(
      damp(currentLookAt.x, targetLookAt.x, CAMERA_DAMPING, dt),
      damp(currentLookAt.y, targetLookAt.y, CAMERA_DAMPING, dt),
      damp(currentLookAt.z, targetLookAt.z, CAMERA_DAMPING, dt)
    );
    camera.lookAt(currentLookAt);
  };

  const dispose = (): void => {
    disposeSceneResources(scene);
  };

  return {
    target,
    scene,
    camera,
    product,
    hotspots,
    setRimLightColor,
    setScrollRotation,
    focusHotspot,
    update,
    dispose
  };
}

export function mountHotspotCards(
  showcase: ProductShowcase,
  container: HTMLElement
): HotspotOverlay {
  const screenPosition = new Vector3();
  const initialBounds = container.getBoundingClientRect();
  let containerWidth = initialBounds.width;
  let containerHeight = initialBounds.height;
  const cards = showcase.hotspots.map((hotspot) => {
    const anchor = showcase.product.getObjectByName(`hotspot_${hotspot.id}`);
    if (!anchor) throw new Error(`Hotspot anchor not found: ${hotspot.id}`);

    const card = document.createElement("button");
    card.type = "button";
    card.className = "product-hotspot";
    card.setAttribute("aria-label", hotspot.label);
    Object.assign(card.style, {
      position: "absolute",
      display: "flex",
      alignItems: "center",
      gap: "0.4rem",
      padding: "0.4rem 0.65rem",
      border: "1px solid rgba(255,255,255,.25)",
      borderRadius: "999px",
      background: "rgba(15,23,42,.9)",
      color: "#fff",
      font: "600 12px/1.2 system-ui,sans-serif",
      whiteSpace: "nowrap",
      cursor: "pointer",
      transform: "translate(-50%,-100%)",
      pointerEvents: "auto"
    });
    card.addEventListener("click", () => showcase.focusHotspot(hotspot.id));
    const arrow = document.createElement("span");
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "↗";
    arrow.style.color = "#fbbf24";
    const label = document.createElement("span");
    label.textContent = hotspot.label;
    card.append(arrow, label);
    container.append(card);
    return { card, anchor };
  });

  const update = (): void => {
    showcase.product.updateWorldMatrix(true, true);
    showcase.camera.updateMatrixWorld();
    for (let index = 0; index < cards.length; index += 1) {
      const { card, anchor } = cards[index]!;
      anchor.getWorldPosition(screenPosition).project(showcase.camera);
      const visible = screenPosition.z >= -1 && screenPosition.z <= 1;
      card.hidden = !visible;
      if (visible) {
        card.style.left = `${(screenPosition.x * 0.5 + 0.5) * containerWidth}px`;
        card.style.top = `${(-screenPosition.y * 0.5 + 0.5) * containerHeight}px`;
      }
    }
  };
  const refreshContainerBounds = (): void => {
    const bounds = container.getBoundingClientRect();
    containerWidth = bounds.width;
    containerHeight = bounds.height;
    update();
  };
  const dispose = (): void => {
    window.removeEventListener("resize", refreshContainerBounds);
    for (const { card } of cards) card.remove();
  };

  window.addEventListener("resize", refreshContainerBounds);
  update();
  return { update, dispose };
}

export async function exportShowcaseGlb(showcase: ProductShowcase): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter();
  showcase.product.updateMatrixWorld(true);
  const output = await exporter.parseAsync(showcase.product, { binary: true });
  if (!(output instanceof ArrayBuffer)) {
    throw new TypeError("GLTFExporter returned JSON instead of binary GLB output.");
  }
  return output;
}
