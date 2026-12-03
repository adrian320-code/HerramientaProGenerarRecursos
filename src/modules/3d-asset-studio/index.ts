import {
  Box3,
  BoxGeometry,
  Color,
  CylinderGeometry,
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
  TorusGeometry,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  PMREMGenerator
} from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { damp, disposeSceneResources } from "../../core/runtime.js";
import type { RenderTarget } from "../../core/runtime.js";
import { createGodRaysRig, createVolumetricFogLayer } from "../atmosphere-shaders/index.js";

export type { RenderTarget } from "../../core/runtime.js";
export type StudioTheme = "dark-crimson" | "dark-cyan" | "light-studio";
export type ProductDisplayMode = "single" | "lineup";
export type PresentationPreset = "three-quarter-hero" | "floating-tilt" | "pedestal-flat";

export interface ShowcaseProduct {
  id: string;
  name: string;
  model: Group | Object3D;
  presentationPreset?: PresentationPreset;
}

export interface HotspotConfig {
  id: string;
  label: string;
  position: [number, number, number];
  productId?: string;
  visibleRange?: [number, number];
}

export interface ProductShowcaseOptions {
  target?: RenderTarget;
  model?: Group | Object3D;
  products?: Array<{
    id: string;
    name: string;
    color: string;
    rimColor: string;
    theme?: StudioTheme;
    presentationPreset?: PresentationPreset;
    model?: Group | Object3D;
  }>;
  renderer?: WebGLRenderer;
  presentationPreset?: PresentationPreset;
  theme?: StudioTheme;
  productColor?: string;
  rimLightColor?: string;
  lightIntensity?: number;
  addReflectiveFloor?: boolean;
  addAmbientFog?: boolean;
  transparentBackground?: boolean;
  fogColor?: string;
  fogDensity?: number;
  hotspots?: HotspotConfig[];
  enableGodRays?: boolean;
  enableVolumetricFog?: boolean;
}

export interface ProductShowcase {
  target: RenderTarget;
  scene: Scene;
  camera: PerspectiveCamera;
  product: Object3D;
  hotspots: HotspotConfig[];
  getProducts(): readonly ShowcaseProduct[];
  setDisplayMode(mode: ProductDisplayMode): void;
  setStudioTheme(theme: StudioTheme): void;
  setRimLightColor(color: string, intensity?: number): void;
  setScrollRotation(progress: number): void;
  setPointerParallax(x: number, y: number): void;
  setIdleMotionEnabled(enabled: boolean): void;
  getRotationProgress(): number;
  selectProduct(id: string): void;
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

const GENERAL_CAMERA_POSITION = new Vector3(0, 0.7, 4.7);
const GENERAL_LOOK_AT = new Vector3(0, -0.15, 0);
const CAMERA_DAMPING = 6;
const ROTATION_DAMPING = 8;
const THEME_DAMPING = 8;

const STUDIO_THEMES: Record<StudioTheme, {
  background: string;
  fog: string;
  floor: string;
  rings: string;
  rim: string;
  fogDensity: number;
  floorMetalness: number;
  floorRoughness: number;
  environmentIntensity: number;
}> = {
  "dark-crimson": {
    background: "#180c16",
    fog: "#24101e",
    floor: "#140d18",
    rings: "#74304b",
    rim: "#ff456b",
    fogDensity: 0.036,
    floorMetalness: 0.32,
    floorRoughness: 0.38,
    environmentIntensity: 0.34
  },
  "dark-cyan": {
    background: "#111827",
    fog: "#111827",
    floor: "#111827",
    rings: "#2b4667",
    rim: "#38bdf8",
    fogDensity: 0.035,
    floorMetalness: 0.24,
    floorRoughness: 0.48,
    environmentIntensity: 0.38
  },
  "light-studio": {
    background: "#eef1f5",
    fog: "#e5e9ef",
    floor: "#d3d9e2",
    rings: "#9daec0",
    rim: "#d97735",
    fogDensity: 0.018,
    floorMetalness: 0.12,
    floorRoughness: 0.62,
    environmentIntensity: 0.62
  }
};

const PRESENTATION_PRESETS: Record<PresentationPreset, {
  rotation: [number, number, number];
  floatAmplitude: number;
}> = {
  "three-quarter-hero": {
    rotation: [0.16, -0.46, -0.1],
    floatAmplitude: 0.028
  },
  "floating-tilt": {
    rotation: [0.22, -0.32, 0.12],
    floatAmplitude: 0.045
  },
  "pedestal-flat": {
    rotation: [0.04, -0.16, 0],
    floatAmplitude: 0.012
  }
};

function isPresentationPreset(value: unknown): value is PresentationPreset {
  return typeof value === "string" && Object.hasOwn(PRESENTATION_PRESETS, value);
}

function createRoomEnvironment(renderer?: WebGLRenderer): WebGLRenderTarget | null {
  if (!renderer) return null;
  const environment = new RoomEnvironment();
  const generator = new PMREMGenerator(renderer);
  try {
    return generator.fromScene(environment, 0.04);
  } finally {
    environment.dispose();
    generator.dispose();
  }
}

function isStudioTheme(value: unknown): value is StudioTheme {
  return typeof value === "string" && Object.hasOwn(STUDIO_THEMES, value);
}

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

interface StudioFloorMaterials {
  floor: MeshStandardMaterial;
  rings: MeshStandardMaterial[];
}

function addStudioFloor(
  scene: Scene,
  theme: StudioTheme,
  target: RenderTarget
): StudioFloorMaterials {
  const colors = STUDIO_THEMES[theme];
  const floorMaterial = new MeshStandardMaterial({
    color: colors.floor,
    metalness: colors.floorMetalness,
    roughness: colors.floorRoughness
  });
  const floor = new Mesh(
    new PlaneGeometry(30, 30),
    floorMaterial
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.15;
  floor.receiveShadow = true;
  scene.add(floor);

  const ringMaterials: MeshStandardMaterial[] = [];
  const ringCount = target === "mobile" ? 0 : 2;
  for (let index = 0; index < ringCount; index += 1) {
    const innerRadius = 0.8 + index * 0.65;
    const material = new MeshStandardMaterial({
      color: colors.rings,
      metalness: 0.12,
      roughness: 0.72,
      transparent: true,
      opacity: 0.1 * (1 - index / 7),
      depthWrite: false
    });
    const ring = new Mesh(
      new RingGeometry(innerRadius, innerRadius + 0.65, 48, 1),
      material
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, -1.14 + index * 0.0005, 0);
    scene.add(ring);
    ringMaterials.push(material);
  }
  return { floor: floorMaterial, rings: ringMaterials };
}

function createProceduralProduct(
  target: RenderTarget,
  color: string,
  variant: number
): Group {
  const mobile = target === "mobile";
  const bodyMaterial = mobile
    ? new MeshStandardMaterial({ color, metalness: 0.45, roughness: 0.3 })
    : new MeshPhysicalMaterial({
        color,
        metalness: 0.55,
        roughness: 0.24,
        clearcoat: 0.7,
        clearcoatRoughness: 0.2
      });
  const detailMaterial = new MeshStandardMaterial({
    color,
    metalness: 0.6,
    roughness: 0.2
  });
  const sphereSegments = mobile ? 12 : 32;
  const sphereRings = mobile ? 8 : 24;
  const radialSegments = mobile ? 10 : 24;
  const product = new Group();

  if (variant % 3 === 1) {
    const body = new Mesh(
      new CylinderGeometry(0.58, 0.68, 1.7, radialSegments, 1),
      bodyMaterial
    );
    const cap = new Mesh(
      new SphereGeometry(0.48, sphereSegments, sphereRings),
      detailMaterial
    );
    cap.scale.set(1, 0.42, 1);
    cap.position.y = 0.99;
    product.add(body, cap);
  } else if (variant % 3 === 2) {
    const body = new Mesh(
      new SphereGeometry(0.82, sphereSegments, sphereRings),
      bodyMaterial
    );
    body.scale.set(0.82, 1.05, 0.72);
    const ring = new Mesh(
      new TorusGeometry(0.52, 0.11, mobile ? 6 : 12, mobile ? 18 : 32),
      detailMaterial
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.15;
    product.add(body, ring);
  } else {
    const body = new Mesh(new BoxGeometry(1.25, 1.7, 0.72), bodyMaterial);
    const cap = new Mesh(
      new SphereGeometry(0.52, sphereSegments, sphereRings),
      detailMaterial
    );
    cap.scale.set(1, 0.35, 0.7);
    cap.position.y = 1.02;
    product.add(body, cap);
  }
  return product;
}

export function createProductShowcase(options: ProductShowcaseOptions = {}): ProductShowcase {
  const target = options.target ?? "web";
  const lightIntensity = options.lightIntensity ?? 2;
  const productColor = options.productColor ?? "#d9e2f2";
  if (options.enableGodRays !== undefined && typeof options.enableGodRays !== "boolean") {
    throw new TypeError("enableGodRays must be a boolean.");
  }
  if (options.enableVolumetricFog !== undefined && typeof options.enableVolumetricFog !== "boolean") {
    throw new TypeError("enableVolumetricFog must be a boolean.");
  }
  if (options.transparentBackground !== undefined && typeof options.transparentBackground !== "boolean") {
    throw new TypeError("transparentBackground must be a boolean.");
  }
  if (options.theme !== undefined && !isStudioTheme(options.theme)) {
    throw new TypeError(`Unknown studio theme: ${options.theme}`);
  }
  if (options.presentationPreset !== undefined && !isPresentationPreset(options.presentationPreset)) {
    throw new TypeError(`Unknown presentation preset: ${options.presentationPreset}`);
  }
  const requestedProducts = options.products?.length ? options.products : null;
  const products = requestedProducts
    ? requestedProducts.map((item) => {
        if (!item.id.trim() || !item.name.trim()) {
          throw new TypeError("Product id and name are required.");
        }
        assertHexColor(item.color, `product ${item.id} color`);
        assertHexColor(item.rimColor, `product ${item.id} rimColor`);
        if (item.theme !== undefined && !isStudioTheme(item.theme)) {
          throw new TypeError(`Unknown studio theme: ${item.theme}`);
        }
        if (item.presentationPreset !== undefined && !isPresentationPreset(item.presentationPreset)) {
          throw new TypeError(`Unknown presentation preset for product ${item.id}: ${item.presentationPreset}`);
        }
        return {
          id: item.id,
          name: item.name,
          color: item.color,
          rimColor: item.rimColor,
          ...(item.theme === undefined ? {} : { theme: item.theme }),
          presentationPreset: item.presentationPreset ?? options.presentationPreset ?? "three-quarter-hero",
          ...(item.model === undefined ? {} : { model: item.model })
        };
      })
    : [{
        id: "default",
        name: "Product",
        color: productColor,
        rimColor: options.rimLightColor ?? STUDIO_THEMES[options.theme ?? "dark-cyan"].rim,
        presentationPreset: options.presentationPreset ?? "three-quarter-hero",
        ...(options.theme === undefined ? {} : { theme: options.theme })
      }];
  if (new Set(products.map((item) => item.id)).size !== products.length) {
    throw new TypeError("Product ids must be unique.");
  }
  const initialTheme = products[0]!.theme ?? options.theme ?? "dark-cyan";
  if (!isStudioTheme(initialTheme)) {
    throw new TypeError(`Unknown studio theme: ${initialTheme}`);
  }
  const initialThemeColors = STUDIO_THEMES[initialTheme];
  const initialRimLightColor = options.rimLightColor ?? products[0]!.rimColor;
  const initialFogColor = options.fogColor ?? initialThemeColors.fog;
  const fogDensity = options.fogDensity ?? initialThemeColors.fogDensity;
  if (!Number.isFinite(lightIntensity) || lightIntensity < 0 || lightIntensity > 10) {
    throw new RangeError("lightIntensity must be between 0 and 10.");
  }
  if (!Number.isFinite(fogDensity) || fogDensity < 0 || fogDensity > 0.2) {
    throw new RangeError("fogDensity must be between 0 and 0.2.");
  }
  assertHexColor(productColor, "productColor");
  assertHexColor(initialRimLightColor, "rimLightColor");
  assertHexColor(initialFogColor, "fogColor");

  const scene = new Scene();
  scene.environmentIntensity = STUDIO_THEMES[initialTheme].environmentIntensity;
  scene.background = options.transparentBackground
    ? null
    : new Color(initialThemeColors.background);
  let activeFog: FogExp2 | null = null;
  if (options.addAmbientFog ?? true) {
    activeFog = new FogExp2(initialFogColor, fogDensity);
    scene.fog = activeFog;
  }
  const godRays = options.enableGodRays
    ? createGodRaysRig({ target })
    : null;
  const volumetricFog = options.enableVolumetricFog
    ? createVolumetricFogLayer({ target })
    : null;
  if (godRays) scene.add(godRays.group);
  if (volumetricFog) scene.add(volumetricFog.group);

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
  const targetRimColor = new Color(initialRimLightColor);
  const rimLights = [
    new PointLight(initialRimLightColor, rimLightIntensity, 18),
    new PointLight(initialRimLightColor, rimLightIntensity * 0.72, 18)
  ];
  rimLights[0]!.position.set(-3, 1.5, -2);
  rimLights[1]!.position.set(3, 0.8, -2.5);
  const rimLightMotion = rimLights.map((light, index) => ({
    x: light.position.x,
    y: light.position.y,
    z: light.position.z,
    phase: index * Math.PI,
    intensityScale: index === 0 ? 1 : 0.72
  }));
  scene.add(...rimLights);

  const floorMaterials = (options.addReflectiveFloor ?? true)
    ? addStudioFloor(scene, initialTheme, target)
    : null;
  const targetBackground = new Color(initialThemeColors.background);
  const targetFogColor = new Color(initialThemeColors.fog);
  const targetFloorColor = new Color(initialThemeColors.floor);
  const targetRingColor = new Color(initialThemeColors.rings);
  let targetFloorMetalness = initialThemeColors.floorMetalness;
  let targetFloorRoughness = initialThemeColors.floorRoughness;
  let targetEnvironmentIntensity = initialThemeColors.environmentIntensity;
  let targetFogDensity = fogDensity;

  const productModels = products.map((item, index) => {
    const model = item.model
      ?? (index === 0 && options.model
        ? options.model
        : createProceduralProduct(target, item.color, index));
    model.name = `product_${item.id}`;
    model.userData.productId = item.id;
    model.userData.productName = item.name;
    model.rotation.set(...PRESENTATION_PRESETS[
      item.presentationPreset ?? "three-quarter-hero"
    ].rotation);
    return { config: item, model };
  });
  const hotspots = (options.hotspots ?? DEFAULT_HOTSPOTS).map((hotspot) => {
    if (!hotspot.id.trim() || !hotspot.label.trim()) {
      throw new TypeError("Hotspot id and label are required.");
    }
    if (
      hotspot.visibleRange
      && (
        hotspot.visibleRange.length !== 2
        || hotspot.visibleRange.some((value) => !Number.isFinite(value) || value < 0 || value > 1)
      )
    ) {
      throw new RangeError(`Hotspot visibleRange must contain two values between 0 and 1: ${hotspot.id}`);
    }
    if (
      hotspot.position.length !== 3
      || hotspot.position.some((value) => !Number.isFinite(value))
    ) {
      throw new TypeError(`Hotspot position must contain three finite coordinates: ${hotspot.id}`);
    }
    const copied = {
      ...hotspot,
      position: [...hotspot.position] as [number, number, number],
      ...(hotspot.visibleRange
        ? { visibleRange: [...hotspot.visibleRange] as [number, number] }
        : {})
    };
    return copied;
  });
  const productIds = new Set(productModels.map(({ config }) => config.id));
  for (const hotspot of hotspots) {
    if (hotspot.productId !== undefined && !productIds.has(hotspot.productId)) {
      throw new RangeError(`Unknown productId for hotspot ${hotspot.id}: ${hotspot.productId}`);
    }
  }
  if (new Set(hotspots.map((hotspot) => hotspot.id)).size !== hotspots.length) {
    throw new TypeError("Hotspot ids must be unique.");
  }

  const roomEnvironmentTarget = createRoomEnvironment(options.renderer);
  scene.environment = roomEnvironmentTarget?.texture ?? null;
  const hotspotAnchorsByProduct = new Map<Object3D, Map<string, Object3D>>();
  for (const { model } of productModels) {
    const anchors = new Map<string, Object3D>();
    for (const hotspot of hotspots) {
      if (hotspot.productId !== undefined && hotspot.productId !== model.userData.productId) continue;
      const anchor = new Object3D();
      anchor.name = `hotspot_${hotspot.id}`;
      anchor.position.fromArray(hotspot.position);
      anchor.userData.hotspot = hotspot;
      model.add(anchor);
      anchors.set(hotspot.id, anchor);
    }
    hotspotAnchorsByProduct.set(model, anchors);
  }

  let activeProduct = productModels[0]!.model;
  let activeHotspotAnchors = hotspotAnchorsByProduct.get(activeProduct)!;
  scene.add(activeProduct);
  const targetCameraPosition = GENERAL_CAMERA_POSITION.clone();
  const targetLookAt = GENERAL_LOOK_AT.clone();
  const currentLookAt = GENERAL_LOOK_AT.clone();
  const focusOffset = new Vector3(0, 0, 2.2);
  const focusQuaternion = new Quaternion();
  let targetRotation = 0;
  let currentRotation = 0;
  let elapsedSeconds = 0;
  let focusedAnchor: Object3D | null = null;
  const showcaseProducts: ShowcaseProduct[] = productModels.map(({ config, model }) => ({
    id: config.id,
    name: config.name,
    model,
    presentationPreset: config.presentationPreset
  }));
  const baseTransforms = productModels.map(({ config, model }, index) => ({
    model,
    position: model.position.clone(),
    scale: model.scale.clone(),
    rotationX: model.rotation.x,
    rotationY: model.rotation.y,
    rotationZ: model.rotation.z,
    floatAmplitude: PRESENTATION_PRESETS[config.presentationPreset ?? "three-quarter-hero"].floatAmplitude,
    motionPhase: index * 0.9
  }));
  const lineupCameraPosition = new Vector3(0, 1.15, 8.6);
  const lineupLookAt = new Vector3(0, -0.1, 0);
  let displayMode: ProductDisplayMode = "single";
  let idleMotionEnabled = true;
  let targetPointerX = 0;
  let targetPointerY = 0;
  let currentPointerX = 0;
  let currentPointerY = 0;

  const getProducts = (): readonly ShowcaseProduct[] => showcaseProducts;

  const setDisplayMode = (mode: ProductDisplayMode): void => {
    if (mode !== "single" && mode !== "lineup") {
      throw new TypeError(`Unknown product display mode: ${mode}`);
    }
    if (displayMode === mode) return;
    displayMode = mode;

    if (mode === "lineup") {
      const lastIndex = baseTransforms.length - 1;
      for (let index = 0; index < baseTransforms.length; index += 1) {
        const transform = baseTransforms[index]!;
        scene.add(transform.model);
        transform.model.visible = true;
        transform.model.position.copy(transform.position);
        const lineupOffset = index === 0
          ? 0
          : (index % 2 === 1 ? -1 : 1) * Math.ceil(index / 2) * 2.5;
        transform.model.position.x += lineupOffset;
        transform.model.scale.copy(transform.scale).multiplyScalar(0.82);
      }
      targetCameraPosition.copy(lineupCameraPosition);
      targetLookAt.copy(lineupLookAt);
      currentRotation = 0;
      targetRotation = 0;
      focusedAnchor = null;
      return;
    }

    for (const transform of baseTransforms) {
      if (transform.model !== activeProduct) scene.remove(transform.model);
      transform.model.position.copy(transform.position);
      transform.model.scale.copy(transform.scale);
    }
    scene.add(activeProduct);
    targetCameraPosition.copy(GENERAL_CAMERA_POSITION);
    targetLookAt.copy(GENERAL_LOOK_AT);
    currentLookAt.copy(GENERAL_LOOK_AT);
    focusedAnchor = null;
  };

  const setStudioTheme = (theme: StudioTheme): void => {
    const colors = STUDIO_THEMES[theme];
    if (!colors) throw new TypeError(`Unknown studio theme: ${theme}`);
    targetBackground.set(colors.background);
    targetFogColor.set(colors.fog);
    targetFloorColor.set(colors.floor);
    targetRingColor.set(colors.rings);
    targetRimColor.set(colors.rim);
    targetFogDensity = colors.fogDensity;
    targetFloorMetalness = colors.floorMetalness;
    targetFloorRoughness = colors.floorRoughness;
    targetEnvironmentIntensity = colors.environmentIntensity;
    if (!activeFog && (options.addAmbientFog ?? true)) {
      activeFog = new FogExp2(targetFogColor, targetFogDensity);
      scene.fog = activeFog;
    }
  };

  const setRimLightColor = (color: string, intensity = rimLightIntensity): void => {
    assertHexColor(color, "rimLightColor");
    assertLightIntensity(intensity);
    rimLightIntensity = intensity;
    targetRimColor.set(color);
    for (const light of rimLights) {
      light.intensity = intensity * (light === rimLights[0] ? 1 : 0.72);
    }
  };

  const setScrollRotation = (progress: number): void => {
    if (!Number.isFinite(progress)) throw new TypeError("progress must be a finite number.");
    targetRotation = Math.min(1, Math.max(0, progress)) * Math.PI * 2;
  };

  const setPointerParallax = (x: number, y: number): void => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new TypeError("Pointer parallax coordinates must be finite.");
    }
    targetPointerX = Math.min(1, Math.max(-1, x));
    targetPointerY = Math.min(1, Math.max(-1, y));
  };

  const setIdleMotionEnabled = (enabled: boolean): void => {
    if (typeof enabled !== "boolean") {
      throw new TypeError("enabled must be a boolean.");
    }
    idleMotionEnabled = enabled;
    if (!enabled) {
      targetPointerX = 0;
      targetPointerY = 0;
    }
  };

  const getRotationProgress = (): number => Math.min(
    1,
    Math.max(0, currentRotation / (Math.PI * 2))
  );

  const selectProduct = (id: string): void => {
    const selected = productModels.find((item) => item.config.id === id);
    if (!selected) throw new RangeError(`Unknown product: ${id}`);
    if (selected.model === activeProduct) return;

    if (displayMode === "single") scene.remove(activeProduct);
    activeProduct = selected.model;
    if (displayMode === "single") {
      const transform = baseTransforms.find((entry) => entry.model === activeProduct);
      activeProduct.rotation.y = (transform?.rotationY ?? 0) + currentRotation;
    }
    activeHotspotAnchors = hotspotAnchorsByProduct.get(activeProduct)!;
    if (displayMode === "single") scene.add(activeProduct);
    focusedAnchor = null;
    targetCameraPosition.copy(displayMode === "lineup" ? lineupCameraPosition : GENERAL_CAMERA_POSITION);
    targetLookAt.copy(displayMode === "lineup" ? lineupLookAt : GENERAL_LOOK_AT);
    if (selected.config.theme) setStudioTheme(selected.config.theme);
    setRimLightColor(selected.config.rimColor);
  };

  const focusHotspot = (hotspotId: string | null): void => {
    if (hotspotId === null) {
      focusedAnchor = null;
      targetCameraPosition.copy(GENERAL_CAMERA_POSITION);
      targetLookAt.copy(GENERAL_LOOK_AT);
      return;
    }

    const anchor = activeHotspotAnchors.get(hotspotId);
    if (!anchor) throw new RangeError(`Unknown hotspot: ${hotspotId}`);
    focusedAnchor = anchor;
    activeProduct.updateWorldMatrix(true, true);
    anchor.getWorldPosition(targetLookAt);
    activeProduct.getWorldQuaternion(focusQuaternion);
    focusOffset.set(0, 0, 2.2).applyQuaternion(focusQuaternion);
    targetCameraPosition.copy(targetLookAt).add(focusOffset);
  };

  const update = (dt: number): void => {
    if (!Number.isFinite(dt) || dt < 0) {
      throw new RangeError("dt must be a finite, non-negative number.");
    }
    currentRotation = damp(currentRotation, targetRotation, ROTATION_DAMPING, dt);
    elapsedSeconds += dt;
    currentPointerX = damp(currentPointerX, targetPointerX, 5, dt);
    currentPointerY = damp(currentPointerY, targetPointerY, 5, dt);

    for (const transform of baseTransforms) {
      if (transform.model !== activeProduct && (displayMode !== "lineup" || !transform.model.visible)) {
        continue;
      }
      if (idleMotionEnabled) {
        const phase = elapsedSeconds * 0.72 + transform.motionPhase;
        transform.model.position.y = transform.position.y + Math.sin(phase) * transform.floatAmplitude;
        transform.model.rotation.x = transform.rotationX + Math.sin(phase * 0.61) * 0.012;
        transform.model.rotation.z = transform.rotationZ + Math.sin(phase * 0.47) * 0.009;
      } else {
        transform.model.position.y = transform.position.y;
        transform.model.rotation.x = transform.rotationX;
        transform.model.rotation.z = transform.rotationZ;
      }
      transform.model.rotation.y = transform.rotationY +
        (transform.model === activeProduct ? currentRotation : 0);
    }

    const themeBlend = 1 - Math.exp(-THEME_DAMPING * dt);
    if (scene.background instanceof Color) scene.background.lerp(targetBackground, themeBlend);
    scene.environmentIntensity += (targetEnvironmentIntensity - scene.environmentIntensity) * themeBlend;
    if (activeFog) {
      activeFog.color.lerp(targetFogColor, themeBlend);
      activeFog.density = damp(activeFog.density, targetFogDensity, THEME_DAMPING, dt);
    }
    if (floorMaterials) {
      floorMaterials.floor.color.lerp(targetFloorColor, themeBlend);
      floorMaterials.floor.metalness = damp(
        floorMaterials.floor.metalness,
        targetFloorMetalness,
        THEME_DAMPING,
        dt
      );
      floorMaterials.floor.roughness = damp(
        floorMaterials.floor.roughness,
        targetFloorRoughness,
        THEME_DAMPING,
        dt
      );
      for (const material of floorMaterials.rings) {
        material.color.lerp(targetRingColor, themeBlend);
      }
    }
    for (let index = 0; index < rimLights.length; index += 1) {
      const light = rimLights[index]!;
      const motion = rimLightMotion[index]!;
      light.color.lerp(targetRimColor, themeBlend);
      if (idleMotionEnabled) {
        const orbit = elapsedSeconds * 0.38 + motion.phase;
        light.position.x = motion.x + Math.sin(orbit) * 0.075;
        light.position.z = motion.z + Math.cos(orbit * 0.83) * 0.06;
        light.intensity = rimLightIntensity * motion.intensityScale *
          (1 + Math.sin(elapsedSeconds * 1.2 + motion.phase) * 0.045);
      } else {
        light.position.set(motion.x, motion.y, motion.z);
        light.intensity = rimLightIntensity * motion.intensityScale;
      }
    }

    if (focusedAnchor) {
      activeProduct.updateWorldMatrix(true, true);
      focusedAnchor.getWorldPosition(targetLookAt);
      activeProduct.getWorldQuaternion(focusQuaternion);
      focusOffset.set(0, 0, 2.2).applyQuaternion(focusQuaternion);
      targetCameraPosition.copy(targetLookAt).add(focusOffset);
    }

    camera.position.set(
      damp(camera.position.x, targetCameraPosition.x + currentPointerX * 0.12, CAMERA_DAMPING, dt),
      damp(camera.position.y, targetCameraPosition.y + currentPointerY * 0.08, CAMERA_DAMPING, dt),
      damp(camera.position.z, targetCameraPosition.z, CAMERA_DAMPING, dt)
    );
    currentLookAt.set(
      damp(currentLookAt.x, targetLookAt.x + currentPointerX * 0.025, CAMERA_DAMPING, dt),
      damp(currentLookAt.y, targetLookAt.y + currentPointerY * 0.018, CAMERA_DAMPING, dt),
      damp(currentLookAt.z, targetLookAt.z, CAMERA_DAMPING, dt)
    );
    camera.lookAt(currentLookAt);
    godRays?.update(elapsedSeconds, camera);
    volumetricFog?.update(getRotationProgress(), elapsedSeconds);
  };

  const dispose = (): void => {
    godRays?.dispose();
    volumetricFog?.dispose();
    for (const { model } of productModels) {
      if (model.parent !== scene) disposeSceneResources(model);
    }
    scene.environment = null;
    disposeSceneResources(scene);
    roomEnvironmentTarget?.dispose();
  };

  return {
    target,
    scene,
    camera,
    get product() {
      return activeProduct;
    },
    getProducts,
    setDisplayMode,
    hotspots,
    setStudioTheme,
    setRimLightColor,
    setScrollRotation,
    setPointerParallax,
    setIdleMotionEnabled,
    getRotationProgress,
    selectProduct,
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
  let activeProduct = showcase.product;
  const cards = showcase.hotspots.map((hotspot) => {
    const appliesToProduct = hotspot.productId === undefined ||
      hotspot.productId === activeProduct.userData.productId;
    const anchor = appliesToProduct
      ? activeProduct.getObjectByName(`hotspot_${hotspot.id}`)
      : null;
    if (appliesToProduct && !anchor) throw new Error(`Hotspot anchor not found: ${hotspot.id}`);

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
    return { card, anchor, hotspot };
  });

  const update = (): void => {
    if (activeProduct !== showcase.product) {
      activeProduct = showcase.product;
      for (const entry of cards) {
        const appliesToProduct = entry.hotspot.productId === undefined ||
          entry.hotspot.productId === activeProduct.userData.productId;
        const anchor = appliesToProduct
          ? activeProduct.getObjectByName(`hotspot_${entry.hotspot.id}`)
          : null;
        if (appliesToProduct && !anchor) {
          throw new Error(`Hotspot anchor not found: ${entry.hotspot.id}`);
        }
        entry.anchor = anchor;
      }
    }
    showcase.product.updateWorldMatrix(true, true);
    showcase.camera.updateMatrixWorld();
    const rotationProgress = showcase.getRotationProgress();
    for (let index = 0; index < cards.length; index += 1) {
      const { card, anchor, hotspot } = cards[index]!;
      if (!anchor) {
        card.hidden = true;
        card.style.display = "none";
        continue;
      }
      const range = hotspot.visibleRange;
      const inRotationRange = !range || (
        range[0] <= range[1]
          ? rotationProgress >= range[0] && rotationProgress <= range[1]
          : rotationProgress >= range[0] || rotationProgress <= range[1]
      );
      if (!inRotationRange) {
        card.hidden = true;
        card.style.display = "none";
        continue;
      }
      anchor.getWorldPosition(screenPosition).project(showcase.camera);
      const visible = screenPosition.z >= -1 && screenPosition.z <= 1;
      card.hidden = !visible;
      card.style.display = visible ? "flex" : "none";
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

export interface GlbAssetAudit {
  meshCount: number;
  primitiveCount: number;
  vertexCount: number;
  triangleCount: number;
}

export async function loadNormalizedGlb(
  url: string,
  targetSize = 2.1
): Promise<Group> {
  if (!url.trim()) throw new TypeError("GLB URL is required.");
  if (!Number.isFinite(targetSize) || targetSize <= 0) {
    throw new RangeError("targetSize must be a positive finite number.");
  }

  const gltf = await new GLTFLoader().loadAsync(url);
  const source = gltf.scene;
  source.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(source);
  const size = bounds.getSize(new Vector3());
  const center = bounds.getCenter(new Vector3());
  const largestDimension = Math.max(size.x, size.y, size.z);
  if (!Number.isFinite(largestDimension) || largestDimension <= 0) {
    throw new TypeError(`GLB has no measurable geometry: ${url}`);
  }

  const scale = targetSize / largestDimension;
  const normalized = new Group();
  normalized.name = "normalized_glb";
  normalized.add(source);
  normalized.scale.setScalar(scale);
  normalized.position.set(
    -center.x * scale,
    -center.y * scale,
    -center.z * scale
  );
  return normalized;
}

export async function auditGlbBuffer(input: Uint8Array): Promise<GlbAssetAudit> {
  const { document } = await readGlbDocument(input);
  const { Primitive } = await import("@gltf-transform/core");
  let primitiveCount = 0;
  let vertexCount = 0;
  let triangleCount = 0;

  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      primitiveCount += 1;
      const positions = primitive.getAttribute("POSITION");
      if (!positions) continue;

      vertexCount += positions.getCount();
      if (primitive.getMode() === Primitive.Mode.TRIANGLES) {
        triangleCount += (primitive.getIndices()?.getCount() ?? positions.getCount()) / 3;
      }
    }
  }

  return {
    meshCount: document.getRoot().listMeshes().length,
    primitiveCount,
    vertexCount,
    triangleCount
  };
}

export async function optimizeGlbBuffer(
  input: Uint8Array,
  target: RenderTarget
): Promise<Uint8Array> {
  if (target !== "web" && target !== "mobile") {
    throw new TypeError('target must be "web" or "mobile".');
  }

  const [{ dedup, prune, weld }, { io, document }] = await Promise.all([
    import("@gltf-transform/functions"),
    readGlbDocument(input)
  ]);
  if (target === "mobile") {
    await document.transform(weld(), dedup(), prune({ keepAttributes: false }));
  } else {
    await document.transform(dedup(), prune({ keepAttributes: false }));
  }
  return io.writeBinary(document);
}

async function readGlbDocument(input: Uint8Array) {
  const [{ Logger, WebIO }, { ALL_EXTENSIONS }] = await Promise.all([
    import("@gltf-transform/core"),
    import("@gltf-transform/extensions")
  ]);
  const logger = new Logger(Logger.Verbosity.SILENT);
  const io = new WebIO()
    .setLogger(logger)
    .registerExtensions(ALL_EXTENSIONS);
  const document = await io.readBinary(input);
  document.setLogger(logger);
  return { io, document };
}
