import {
  AmbientLight,
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
  SphereGeometry,
  Vector3
} from "three";
import type { RenderTarget } from "../3d-asset-studio/index.js";

export type ScrollPreset = "product-detail" | "clouds-to-orbit";

export interface ScrollCameraRigOptions {
  target?: RenderTarget;
  preset?: ScrollPreset;
  startPosition?: [number, number, number];
  endPosition?: [number, number, number];
  startLookAt?: [number, number, number];
  endLookAt?: [number, number, number];
  fov?: number;
}

export interface ScrollCameraRig {
  target: RenderTarget;
  preset: ScrollPreset;
  scene: Scene;
  camera: PerspectiveCamera;
  world: Group;
  update(progress: number): void;
}

const PRESETS: Record<ScrollPreset, {
  startPosition: [number, number, number];
  endPosition: [number, number, number];
  startLookAt: [number, number, number];
  endLookAt: [number, number, number];
}> = {
  "product-detail": {
    startPosition: [0, 0, 6],
    endPosition: [0.6, 0.25, 2.2],
    startLookAt: [0, 0, 0],
    endLookAt: [0, 0, 0]
  },
  "clouds-to-orbit": {
    startPosition: [0, 1, 2.5],
    endPosition: [0, 3, 18],
    startLookAt: [0, 0, 0],
    endLookAt: [0, 0, 0]
  }
};

export function createScrollCameraRig(options: ScrollCameraRigOptions = {}): ScrollCameraRig {
  const target = options.target ?? "web";
  const preset = options.preset ?? "product-detail";
  const fov = options.fov ?? 38;
  if (!Number.isFinite(fov) || fov <= 0 || fov >= 180) {
    throw new RangeError("fov must be greater than 0 and less than 180 degrees.");
  }
  const presetValues = PRESETS[preset];
  const startPosition = new Vector3(...(options.startPosition ?? presetValues.startPosition));
  const endPosition = new Vector3(...(options.endPosition ?? presetValues.endPosition));
  const startLookAt = new Vector3(...(options.startLookAt ?? presetValues.startLookAt));
  const endLookAt = new Vector3(...(options.endLookAt ?? presetValues.endLookAt));
  const scene = new Scene();
  const camera = new PerspectiveCamera(fov, 1, 0.1, 1000);
  const world = new Group();
  scene.add(world);
  scene.add(new AmbientLight("#ffffff", 1.2));

  if (preset === "clouds-to-orbit") {
    const globe = new Mesh(
      new SphereGeometry(1, 32, 24),
      new MeshStandardMaterial({ color: "#2563eb", roughness: 0.8, metalness: 0.05 })
    );
    const cloudLayer = new Group();
    const cloudMaterial = new MeshStandardMaterial({
      color: "#dbeafe",
      transparent: true,
      opacity: 0.35,
      roughness: 1
    });
    for (let index = 0; index < 14; index += 1) {
      const angle = index * 2.399963;
      const y = 1 - (index / 13) * 2;
      const radius = Math.sqrt(1 - y * y) * 1.06;
      const puff = new Mesh(new SphereGeometry(0.16, 8, 6), cloudMaterial);
      puff.position.set(Math.cos(angle) * radius, y * 1.06, Math.sin(angle) * radius);
      puff.scale.set(1.7, 0.55, 1);
      cloudLayer.add(puff);
    }
    const surface = new Mesh(
      new BoxGeometry(5, 0.08, 5),
      new MeshStandardMaterial({ color: "#173d55", emissive: "#064e3b", emissiveIntensity: 0.3 })
    );
    surface.position.set(0, -1.3, 0);
    world.add(globe, cloudLayer, surface);
    const orbitLight = new PointLight("#7dd3fc", 180, 40);
    orbitLight.position.set(-4, 5, 6);
    scene.add(orbitLight);
  } else {
    const sampleProduct = new Mesh(
      new BoxGeometry(1.4, 1.8, 0.9),
      new MeshStandardMaterial({ color: "#cbd5e1", metalness: 0.45, roughness: 0.28 })
    );
    const keyLight = new PointLight("#ffffff", 160, 20);
    keyLight.position.set(3, 4, 5);
    world.add(sampleProduct);
    scene.add(keyLight);
  }

  const update = (progress: number): void => {
    if (!Number.isFinite(progress)) throw new TypeError("progress must be a finite number.");
    const amount = Math.min(1, Math.max(0, progress));
    camera.position.lerpVectors(startPosition, endPosition, amount);
    camera.lookAt(new Vector3().lerpVectors(startLookAt, endLookAt, amount));
    camera.updateProjectionMatrix();
  };
  update(0);

  return { target, preset, scene, camera, world, update };
}

export function bindScrollProgress(
  rig: ScrollCameraRig,
  element: HTMLElement,
  onProgress?: (progress: number) => void
): () => void {
  const updateFromScroll = (): void => {
    const bounds = element.getBoundingClientRect();
    const travel = bounds.height - window.innerHeight;
    const progress = travel <= 0 ? 1 : Math.min(1, Math.max(0, -bounds.top / travel));
    rig.update(progress);
    onProgress?.(progress);
  };

  window.addEventListener("scroll", updateFromScroll, { passive: true });
  window.addEventListener("resize", updateFromScroll);
  updateFromScroll();
  return () => {
    window.removeEventListener("scroll", updateFromScroll);
    window.removeEventListener("resize", updateFromScroll);
  };
}
