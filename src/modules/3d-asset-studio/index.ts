import {
  BoxGeometry,
  Color,
  ConeGeometry,
  FogExp2,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  SphereGeometry,
  Vector3
} from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

export type RenderTarget = "web" | "mobile";

export interface HotspotConfig {
  id: string;
  label: string;
  position: [number, number, number];
}

export interface ProductShowcaseOptions {
  target?: RenderTarget;
  productColor?: string;
  rimLightColor?: string;
  lightIntensity?: number;
  addReflectiveFloor?: boolean;
  addAmbientFog?: boolean;
  hotspots?: HotspotConfig[];
}

export interface ProductShowcase {
  target: RenderTarget;
  scene: Scene;
  camera: PerspectiveCamera;
  product: Group;
  hotspots: HotspotConfig[];
}

export interface HotspotOverlay {
  update(): void;
  dispose(): void;
}

const DEFAULT_HOTSPOTS: HotspotConfig[] = [
  { id: "material", label: "Acabado premium", position: [0.7, 0.35, 0.35] },
  { id: "detail", label: "Diseño compacto", position: [-0.65, -0.2, 0.4] }
];

function assertHexColor(value: string, name: string): void {
  if (!/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)) {
    throw new TypeError(`${name} must be a hexadecimal color.`);
  }
}

export function createProductShowcase(options: ProductShowcaseOptions = {}): ProductShowcase {
  const target = options.target ?? "web";
  const lightIntensity = options.lightIntensity ?? 2;
  const productColor = options.productColor ?? "#d9e2f2";
  const rimLightColor = options.rimLightColor ?? "#38bdf8";
  if (!Number.isFinite(lightIntensity) || lightIntensity < 0 || lightIntensity > 10) {
    throw new RangeError("lightIntensity must be between 0 and 10.");
  }
  assertHexColor(productColor, "productColor");
  assertHexColor(rimLightColor, "rimLightColor");

  const scene = new Scene();
  scene.background = new Color("#111827");
  if (options.addAmbientFog ?? true) scene.fog = new FogExp2("#111827", 0.035);

  const camera = new PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(3.2, 2.2, 4.5);
  camera.lookAt(0, 0, 0);

  const fillLight = new PointLight("#ffffff", lightIntensity * 50, 20);
  fillLight.position.set(-3, 3, 2);
  scene.add(fillLight);
  const keyLight = new PointLight("#ffffff", lightIntensity * 70, 20);
  keyLight.position.set(3, 4, 4);
  scene.add(keyLight);

  const rimLight = new PointLight(rimLightColor, lightIntensity * 100, 18);
  rimLight.position.set(-3, 1.5, -2);
  scene.add(rimLight);

  const product = new Group();
  const material = new MeshPhysicalMaterial({
    color: productColor,
    metalness: 0.55,
    roughness: 0.24,
    clearcoat: 0.7,
    clearcoatRoughness: 0.2
  });
  const body = new Mesh(new BoxGeometry(1.25, 1.7, 0.72), material);
  const cap = new Mesh(
    new SphereGeometry(0.52, 32, 24),
    new MeshStandardMaterial({ color: productColor, metalness: 0.6, roughness: 0.2 })
  );
  cap.scale.set(1, 0.35, 0.7);
  cap.position.y = 1.02;
  product.add(body, cap);
  scene.add(product);

  if (options.addReflectiveFloor ?? true) {
    const floor = new Mesh(
      new PlaneGeometry(30, 30),
      new MeshStandardMaterial({ color: "#182235", metalness: 0.65, roughness: 0.28 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.15;
    floor.receiveShadow = true;
    scene.add(floor);
  }

  const hotspots = (options.hotspots ?? DEFAULT_HOTSPOTS).map((hotspot) => ({
    ...hotspot,
    position: [...hotspot.position] as [number, number, number]
  }));
  for (const hotspot of hotspots) {
    const pin = new Mesh(
      new SphereGeometry(target === "mobile" ? 0.055 : 0.07, 12, 8),
      new MeshStandardMaterial({ color: "#fbbf24", emissive: "#7c4a03", emissiveIntensity: 0.5 })
    );
    pin.position.copy(new Vector3(...hotspot.position));
    const arrow = new Mesh(
      new ConeGeometry(target === "mobile" ? 0.035 : 0.045, 0.14, 8),
      new MeshStandardMaterial({ color: "#fbbf24" })
    );
    arrow.position.copy(pin.position).add(new Vector3(0, 0.12, 0));
    product.add(pin, arrow);
  }

  return { target, scene, camera, product, hotspots };
}

export function mountHotspotCards(
  showcase: ProductShowcase,
  container: HTMLElement
): HotspotOverlay {
  const cards = showcase.hotspots.map((hotspot) => {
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
    const arrow = document.createElement("span");
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "↗";
    arrow.style.color = "#fbbf24";
    const label = document.createElement("span");
    label.textContent = hotspot.label;
    card.append(arrow, label);
    container.append(card);
    return { card, position: new Vector3(...hotspot.position) };
  });

  const update = (): void => {
    const bounds = container.getBoundingClientRect();
    for (const { card, position } of cards) {
      const screenPosition = showcase.product.localToWorld(position.clone()).project(showcase.camera);
      const visible = screenPosition.z >= -1 && screenPosition.z <= 1;
      card.hidden = !visible;
      if (visible) {
        card.style.left = `${(screenPosition.x * 0.5 + 0.5) * bounds.width}px`;
        card.style.top = `${(-screenPosition.y * 0.5 + 0.5) * bounds.height}px`;
      }
    }
  };
  const dispose = (): void => {
    for (const { card } of cards) card.remove();
  };

  update();
  return { update, dispose };
}

export async function exportShowcaseGlb(showcase: ProductShowcase): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter();
  const output = await exporter.parseAsync(showcase.scene, { binary: true });
  if (!(output instanceof ArrayBuffer)) {
    throw new TypeError("GLTFExporter returned JSON instead of binary GLB output.");
  }
  return output;
}
