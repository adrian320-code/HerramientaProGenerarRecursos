import {
  AmbientLight,
  BufferGeometry,
  BoxGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  DoubleSide,
  Float32BufferAttribute,
  FogExp2,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PointLight,
  Scene,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  Vector3,
  WireframeGeometry
} from "three";
import { damp, disposeSceneResources } from "../../core/runtime.js";
import type { RenderTarget } from "../../core/runtime.js";
import { createGodRaysRig, createVolumetricFogLayer } from "../atmosphere-shaders/index.js";

export type ScrollPreset = "product-detail" | "clouds-to-orbit";

export interface GlobePinConfig {
  id: string;
  label: string;
  lat: number;
  lon: number;
}

export interface ScrollCameraAct {
  id: string;
  range: [number, number];
  cameraPosition: [number, number, number];
  lookAt: [number, number, number];
  fogColor?: string;
  fogDensity?: number;
}

export interface ScrollCameraRigOptions {
  target?: RenderTarget;
  preset?: ScrollPreset;
  startPosition?: [number, number, number];
  endPosition?: [number, number, number];
  startLookAt?: [number, number, number];
  endLookAt?: [number, number, number];
  fov?: number;
  damping?: number;
  fogDensity?: number;
  globePins?: GlobePinConfig[];
  acts?: ScrollCameraAct[];
  enableGodRays?: boolean;
  enableVolumetricFog?: boolean;
}

export interface ScrollCameraRig {
  target: RenderTarget;
  preset: ScrollPreset;
  scene: Scene;
  camera: PerspectiveCamera;
  world: Group;
  globe: Group | null;
  globePins: GlobePinConfig[];
  readonly targetProgress: number;
  readonly currentProgress: number;
  update(progress: number, dt?: number): void;
  dispose(): void;
}

export interface GlobePinOverlay {
  update(): void;
  dispose(): void;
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
    startPosition: [0, 0.35, 2.8],
    endPosition: [0, 3.2, 18],
    startLookAt: [0, -0.85, 0],
    endLookAt: [0, 0, 0]
  }
};

const GLOBE_RADIUS = 1;
const PIN_RADIUS = 1.025;
const ACT_RANGE_TOLERANCE = 1e-6;
const CONTINENTS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[-168, 70], [-140, 65], [-125, 50], [-130, 32], [-115, 25], [-100, 15], [-82, 8], [-76, 22], [-96, 32], [-80, 46], [-62, 53], [-78, 62], [-105, 74], [-135, 72]],
  [[-81, 12], [-66, 10], [-52, -2], [-45, -19], [-54, -39], [-70, -55], [-78, -31], [-73, -8]],
  [[-12, 36], [8, 58], [34, 70], [76, 72], [112, 62], [148, 51], [138, 35], [118, 22], [103, 8], [82, 5], [66, 22], [48, 30], [35, 10], [24, -4], [12, 5], [2, 32]],
  [[-18, 35], [4, 37], [31, 30], [43, 12], [35, -10], [21, -35], [8, -34], [-4, -18], [-16, 2]],
  [[112, -11], [132, -10], [153, -22], [146, -39], [127, -44], [114, -30]]
];

function clampProgress(progress: number): number {
  return Math.min(1, Math.max(0, progress));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const amount = clampProgress((value - edge0) / (edge1 - edge0));
  return amount * amount * (3 - 2 * amount);
}

function makeLinearControlPoints(start: Vector3, end: Vector3): Vector3[] {
  return [
    start.clone(),
    start.clone().lerp(end, 1 / 3),
    start.clone().lerp(end, 2 / 3),
    end.clone()
  ];
}

function createPositionCurve(
  preset: ScrollPreset,
  start: Vector3,
  end: Vector3
): CatmullRomCurve3 {
  const points = preset === "clouds-to-orbit"
    ? [
        start,
        new Vector3(start.x + 1.4, start.y + 0.7, start.z + 0.8),
        new Vector3(2.5, 2.5, 4.5),
        new Vector3(-3.2, 5.7, 9),
        end
      ]
    : makeLinearControlPoints(start, end);
  return new CatmullRomCurve3(points, false, "centripetal");
}

function createLookAtCurve(
  preset: ScrollPreset,
  start: Vector3,
  end: Vector3
): CatmullRomCurve3 {
  const points = preset === "clouds-to-orbit"
    ? [
        start,
        new Vector3(0, -0.35, 0),
        new Vector3(0, 0.2, 0),
        new Vector3(-0.4, 0.25, 0),
        end
      ]
    : makeLinearControlPoints(start, end);
  return new CatmullRomCurve3(points, false, "centripetal");
}

function copyGlobePins(pins: GlobePinConfig[] | undefined): GlobePinConfig[] {
  const copied = (pins ?? []).map((pin) => {
    if (!pin.id || !pin.label) throw new TypeError("Globe pin id and label are required.");
    if (!Number.isFinite(pin.lat) || pin.lat < -90 || pin.lat > 90) {
      throw new RangeError(`Globe pin latitude must be between -90 and 90: ${pin.id}`);
    }
    if (!Number.isFinite(pin.lon) || pin.lon < -180 || pin.lon > 180) {
      throw new RangeError(`Globe pin longitude must be between -180 and 180: ${pin.id}`);
    }
    return { ...pin };
  });
  if (new Set(copied.map((pin) => pin.id)).size !== copied.length) {
    throw new TypeError("Globe pin ids must be unique.");
  }
  return copied;
}

interface PreparedScrollCameraAct {
  id: string;
  range: [number, number];
  cameraPosition: [number, number, number];
  lookAt: [number, number, number];
  fogColor: Color;
  fogDensity: number;
}

function copyCameraActs(
  acts: ScrollCameraAct[] | undefined,
  defaultFogColor: string,
  defaultFogDensity: number
): PreparedScrollCameraAct[] {
  if (acts === undefined) return [];
  if (acts.length === 0) throw new TypeError("acts must contain at least one camera act.");

  const copied = acts.map((act) => {
    if (!act.id.trim()) throw new TypeError("Camera act id is required.");
    if (
      act.range.length !== 2
      || !Number.isFinite(act.range[0])
      || !Number.isFinite(act.range[1])
      || act.range[0] < 0
      || act.range[1] > 1
      || act.range[0] >= act.range[1]
    ) {
      throw new RangeError(`Camera act range must be increasing within 0..1: ${act.id}`);
    }
    if (
      act.cameraPosition.length !== 3
      || act.cameraPosition.some((value) => !Number.isFinite(value))
      || act.lookAt.length !== 3
      || act.lookAt.some((value) => !Number.isFinite(value))
    ) {
      throw new TypeError(`Camera act positions must contain three finite coordinates: ${act.id}`);
    }
    const fogColor = act.fogColor ?? defaultFogColor;
    if (!/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(fogColor)) {
      throw new TypeError(`Camera act fogColor must be a 3- or 6-digit hexadecimal color: ${act.id}`);
    }
    const actFogDensity = act.fogDensity ?? defaultFogDensity;
    if (!Number.isFinite(actFogDensity) || actFogDensity < 0 || actFogDensity > 0.2) {
      throw new RangeError(`Camera act fogDensity must be between 0 and 0.2: ${act.id}`);
    }
    return {
      id: act.id,
      range: [...act.range] as [number, number],
      cameraPosition: [...act.cameraPosition] as [number, number, number],
      lookAt: [...act.lookAt] as [number, number, number],
      fogColor: new Color(fogColor),
      fogDensity: actFogDensity
    };
  });

  copied.sort((first, second) => first.range[0] - second.range[0]);
  if (new Set(copied.map((act) => act.id)).size !== copied.length) {
    throw new TypeError("Camera act ids must be unique.");
  }
  if (Math.abs(copied[0]!.range[0]) > ACT_RANGE_TOLERANCE) {
    throw new RangeError("Camera act ranges must begin at 0.");
  }
  for (let index = 1; index < copied.length; index += 1) {
    if (Math.abs(copied[index]!.range[0] - copied[index - 1]!.range[1]) > ACT_RANGE_TOLERANCE) {
      throw new RangeError("Camera act ranges must be contiguous and non-overlapping.");
    }
  }
  if (Math.abs(copied[copied.length - 1]!.range[1] - 1) > ACT_RANGE_TOLERANCE) {
    throw new RangeError("Camera act ranges must end at 1.");
  }
  return copied;
}

function addTerrain(world: Group, target: RenderTarget): void {
  const terrain = new Group();
  terrain.name = "low-poly-terrain";

  const rockMaterial = new MeshStandardMaterial({
    color: "#18232e",
    emissive: "#101820",
    emissiveIntensity: 0.3,
    roughness: 0.96,
    flatShading: true
  });
  const base = new Mesh(new BoxGeometry(8, 0.4, 8), rockMaterial);
  base.position.y = -1.58;
  terrain.add(base);

  const mountainGeometry = new ConeGeometry(1, 1, target === "mobile" ? 5 : 6, 1);
  const mountainSeeds: ReadonlyArray<readonly [number, number, number, number]> = [
    [-1.6, -1.6, 1.25, 1.7],
    [0, -2.1, 1.5, 2.3],
    [1.8, -1.5, 1.15, 1.5],
    [-2.5, 0.1, 0.9, 1.3],
    [2.4, 0.2, 1.1, 1.6],
    [-0.9, 1.7, 0.85, 1.2],
    [1.2, 1.8, 0.9, 1.4]
  ];
  for (const [x, z, radius, height] of mountainSeeds) {
    const mountain = new Mesh(mountainGeometry, rockMaterial);
    mountain.position.set(x, -1.38 + height / 2, z);
    mountain.scale.set(radius, height, radius);
    terrain.add(mountain);
  }
  world.add(terrain);
}

function createSphericalContinent(shape: Shape, subdivisionCount: number): BufferGeometry {
  const planarGeometry = new ShapeGeometry(shape);
  const planarPositions = planarGeometry.getAttribute("position");
  const planarIndex = planarGeometry.getIndex();
  const triangleCount = (planarIndex?.count ?? planarPositions.count) / 3;
  const sphericalPositions: number[] = [];
  const radius = GLOBE_RADIUS + 0.025;

  const addPoint = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    alongB: number,
    alongC: number
  ): void => {
    const longitude = (ax * (1 - alongB - alongC) + bx * alongB + cx * alongC) * Math.PI / 180;
    const latitude = (ay * (1 - alongB - alongC) + by * alongB + cy * alongC) * Math.PI / 180;
    const latitudeRadius = radius * Math.cos(latitude);
    sphericalPositions.push(
      latitudeRadius * Math.sin(longitude),
      radius * Math.sin(latitude),
      latitudeRadius * Math.cos(longitude)
    );
  };

  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    const first = planarIndex ? planarIndex.getX(triangle * 3) : triangle * 3;
    const second = planarIndex ? planarIndex.getX(triangle * 3 + 1) : triangle * 3 + 1;
    const third = planarIndex ? planarIndex.getX(triangle * 3 + 2) : triangle * 3 + 2;
    const ax = planarPositions.getX(first);
    const ay = planarPositions.getY(first);
    const bx = planarPositions.getX(second);
    const by = planarPositions.getY(second);
    const cx = planarPositions.getX(third);
    const cy = planarPositions.getY(third);

    for (let alongB = 0; alongB < subdivisionCount; alongB += 1) {
      for (let alongC = 0; alongC < subdivisionCount - alongB; alongC += 1) {
        const b0 = alongB / subdivisionCount;
        const c0 = alongC / subdivisionCount;
        const b1 = (alongB + 1) / subdivisionCount;
        const c1 = (alongC + 1) / subdivisionCount;
        addPoint(ax, ay, bx, by, cx, cy, b0, c0);
        addPoint(ax, ay, bx, by, cx, cy, b1, c0);
        addPoint(ax, ay, bx, by, cx, cy, b0, c1);

        if (alongB + alongC < subdivisionCount - 1) {
          addPoint(ax, ay, bx, by, cx, cy, b1, c0);
          addPoint(ax, ay, bx, by, cx, cy, b1, c1);
          addPoint(ax, ay, bx, by, cx, cy, b0, c1);
        }
      }
    }
  }

  planarGeometry.dispose();
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(sphericalPositions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function addOrbitWorld(
  scene: Scene,
  world: Group,
  target: RenderTarget,
  pins: GlobePinConfig[],
  baseFogDensity: number
): { globe: Group; cloudMaterial: MeshStandardMaterial; fog: FogExp2 } {
  addTerrain(world, target);

  const terrainLight = new PointLight("#f0a86b", 260, 22);
  terrainLight.position.set(-5, 1.4, 4);
  scene.add(terrainLight);

  const globe = new Group();
  globe.name = "globe";
  const globeSegments = target === "mobile" ? 24 : 48;
  const globeRings = target === "mobile" ? 16 : 32;
  const globeGeometry = new SphereGeometry(GLOBE_RADIUS, globeSegments, globeRings);
  const globeSurface = new Mesh(
    globeGeometry,
    new MeshStandardMaterial({ color: "#1d5e91", roughness: 0.82, metalness: 0.04 })
  );
  globeSurface.name = "globe-surface";
  globe.add(globeSurface);

  const landMaterial = new MeshStandardMaterial({
    color: "#527f58",
    roughness: 0.92,
    metalness: 0,
    side: DoubleSide
  });
  for (const coordinates of CONTINENTS) {
    const shape = new Shape();
    const firstCoordinate = coordinates[0]!;
    shape.moveTo(firstCoordinate[0], firstCoordinate[1]);
    for (let index = 1; index < coordinates.length; index += 1) {
      const coordinate = coordinates[index]!;
      shape.lineTo(coordinate[0], coordinate[1]);
    }
    shape.closePath();

    const landGeometry = createSphericalContinent(shape, target === "mobile" ? 10 : 14);
    const continent = new Mesh(landGeometry, landMaterial);
    continent.name = "globe-continent";
    globe.add(continent);
  }

  const grid = new LineSegments(
    new WireframeGeometry(globeGeometry),
    new LineBasicMaterial({ color: "#8bd5f5", transparent: true, opacity: 0.18 })
  );
  grid.name = "globe-grid";
  globe.add(grid);
  world.add(globe);

  const cloudMaterial = new MeshStandardMaterial({
    color: "#d8efff",
    transparent: true,
    opacity: 0,
    roughness: 1,
    depthWrite: false
  });
  const cloudGeometry = new SphereGeometry(0.55, target === "mobile" ? 8 : 12, target === "mobile" ? 5 : 8);
  const cloudBand = new Group();
  cloudBand.name = "atmospheric-clouds";
  for (let index = 0; index < 14; index += 1) {
    const angle = index * 2.399963;
    const height = -0.2 + (index % 5) * 0.38;
    const radius = 1.65 + (index % 3) * 0.32;
    const puff = new Mesh(cloudGeometry, cloudMaterial);
    puff.position.set(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
    puff.scale.set(1.7, 0.42, 0.9);
    cloudBand.add(puff);
  }
  world.add(cloudBand);

  const pinGeometry = new SphereGeometry(
    0.025,
    target === "mobile" ? 6 : 10,
    target === "mobile" ? 4 : 6
  );
  const pinMaterial = new MeshBasicMaterial({ color: "#ffcf5a" });
  for (const pin of pins) {
    const anchor = new Group();
    anchor.name = `globePin_${pin.id}`;
    const latitude = pin.lat * Math.PI / 180;
    const longitude = pin.lon * Math.PI / 180;
    const latitudeRadius = PIN_RADIUS * Math.cos(latitude);
    anchor.position.set(
      latitudeRadius * Math.sin(longitude),
      PIN_RADIUS * Math.sin(latitude),
      latitudeRadius * Math.cos(longitude)
    );
    anchor.userData.globePin = pin;
    const marker = new Mesh(pinGeometry, pinMaterial);
    marker.name = `globePinMarker_${pin.id}`;
    anchor.add(marker);
    globe.add(anchor);
  }

  const fog = new FogExp2("#0b1725", baseFogDensity);
  scene.fog = fog;
  return { globe, cloudMaterial, fog };
}

export function createScrollCameraRig(options: ScrollCameraRigOptions = {}): ScrollCameraRig {
  const target = options.target ?? "web";
  const preset = options.preset ?? "product-detail";
  const fov = options.fov ?? 38;
  const damping = options.damping ?? 8;
  const fogDensity = options.fogDensity ?? 0.008;
  if (!Number.isFinite(fov) || fov <= 0 || fov >= 180) {
    throw new RangeError("fov must be greater than 0 and less than 180 degrees.");
  }
  if (!Number.isFinite(damping) || damping < 0 || damping > 100) {
    throw new RangeError("damping must be between 0 and 100.");
  }
  if (!Number.isFinite(fogDensity) || fogDensity < 0 || fogDensity > 0.2) {
    throw new RangeError("fogDensity must be between 0 and 0.2.");
  }
  if (options.enableGodRays !== undefined && typeof options.enableGodRays !== "boolean") {
    throw new TypeError("enableGodRays must be a boolean.");
  }
  if (options.enableVolumetricFog !== undefined && typeof options.enableVolumetricFog !== "boolean") {
    throw new TypeError("enableVolumetricFog must be a boolean.");
  }
  if (preset !== "clouds-to-orbit" && (options.globePins?.length ?? 0) > 0) {
    throw new TypeError("globePins can only be used with the clouds-to-orbit preset.");
  }

  const cameraActs = copyCameraActs(
    options.acts,
    preset === "clouds-to-orbit" ? "#0b1725" : "#101827",
    fogDensity
  );
  const globePins = copyGlobePins(options.globePins);
  const presetValues = PRESETS[preset];
  const startPosition = new Vector3(...(options.startPosition ?? presetValues.startPosition));
  const endPosition = new Vector3(...(options.endPosition ?? presetValues.endPosition));
  const startLookAt = new Vector3(...(options.startLookAt ?? presetValues.startLookAt));
  const endLookAt = new Vector3(...(options.endLookAt ?? presetValues.endLookAt));
  const positionCurve = createPositionCurve(preset, startPosition, endPosition);
  const lookAtCurve = createLookAtCurve(preset, startLookAt, endLookAt);
  const cameraPosition = new Vector3();
  const lookAtPosition = new Vector3();
  positionCurve.getLengths();
  lookAtCurve.getLengths();

  const scene = new Scene();
  const camera = new PerspectiveCamera(fov, 1, 0.1, 1000);
  const world = new Group();
  scene.add(world);
  scene.add(new AmbientLight("#ffffff", preset === "clouds-to-orbit" ? 0.55 : 1.2));

  let globe: Group | null = null;
  let cloudMaterial: MeshStandardMaterial | null = null;
  let atmosphereFog: FogExp2 | null = null;
  if (preset === "clouds-to-orbit") {
    const orbit = addOrbitWorld(scene, world, target, globePins, fogDensity);
    globe = orbit.globe;
    cloudMaterial = orbit.cloudMaterial;
    atmosphereFog = orbit.fog;
    const orbitLight = new PointLight("#7dd3fc", 180, 40);
    orbitLight.position.set(-4, 5, 6);
    scene.add(orbitLight);
  } else if (cameraActs.length > 0) {
    atmosphereFog = new FogExp2(cameraActs[0]!.fogColor, cameraActs[0]!.fogDensity);
    scene.fog = atmosphereFog;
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

  if (cameraActs.length > 0 && atmosphereFog) {
    atmosphereFog.color.copy(cameraActs[0]!.fogColor);
    atmosphereFog.density = cameraActs[0]!.fogDensity;
  }
  const godRays = options.enableGodRays
    ? createGodRaysRig({ target })
    : null;
  const volumetricFog = options.enableVolumetricFog
    ? createVolumetricFogLayer({ target })
    : null;
  if (godRays) scene.add(godRays.group);
  if (volumetricFog) scene.add(volumetricFog.group);

  let targetProgress = 0;
  let currentProgress = 0;
  let elapsedSeconds = 0;
  let disposed = false;

  const update = (progress: number, dt = 1 / 60): void => {
    if (disposed) return;
    if (!Number.isFinite(progress)) throw new TypeError("progress must be a finite number.");
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError("dt must be finite and non-negative.");
    targetProgress = clampProgress(progress);
    currentProgress = damping === 0
      ? targetProgress
      : damp(currentProgress, targetProgress, damping, dt);
    elapsedSeconds += dt;

    if (cameraActs.length > 0) {
      let actIndex = cameraActs.length - 1;
      for (let index = 0; index < cameraActs.length - 1; index += 1) {
        if (currentProgress < cameraActs[index]!.range[1]) {
          actIndex = index;
          break;
        }
      }
      const currentAct = cameraActs[actIndex]!;
      const nextAct = cameraActs[actIndex + 1] ?? currentAct;
      const transitionProgress = actIndex === cameraActs.length - 1
        ? 0
        : clampProgress(
            (currentProgress - currentAct.range[0])
            / (currentAct.range[1] - currentAct.range[0])
          );
      const easedProgress = transitionProgress * transitionProgress * (3 - 2 * transitionProgress);
      camera.position.set(
        currentAct.cameraPosition[0]
          + (nextAct.cameraPosition[0] - currentAct.cameraPosition[0]) * easedProgress,
        currentAct.cameraPosition[1]
          + (nextAct.cameraPosition[1] - currentAct.cameraPosition[1]) * easedProgress,
        currentAct.cameraPosition[2]
          + (nextAct.cameraPosition[2] - currentAct.cameraPosition[2]) * easedProgress
      );
      lookAtPosition.set(
        currentAct.lookAt[0] + (nextAct.lookAt[0] - currentAct.lookAt[0]) * easedProgress,
        currentAct.lookAt[1] + (nextAct.lookAt[1] - currentAct.lookAt[1]) * easedProgress,
        currentAct.lookAt[2] + (nextAct.lookAt[2] - currentAct.lookAt[2]) * easedProgress
      );
      if (atmosphereFog) {
        atmosphereFog.color.copy(currentAct.fogColor).lerp(nextAct.fogColor, easedProgress);
        atmosphereFog.density = currentAct.fogDensity
          + (nextAct.fogDensity - currentAct.fogDensity) * easedProgress;
        volumetricFog?.setAtmosphere(atmosphereFog.color, atmosphereFog.density);
      }
    } else {
      positionCurve.getPointAt(currentProgress, cameraPosition);
      lookAtCurve.getPointAt(currentProgress, lookAtPosition);
      camera.position.copy(cameraPosition);
    }
    camera.lookAt(lookAtPosition);

    if (cloudMaterial) {
      const cloudEnvelope = smoothstep(0.2, 0.42, currentProgress)
        * (1 - smoothstep(0.55, 0.78, currentProgress));
      cloudMaterial.opacity = 0.62 * cloudEnvelope;
      if (atmosphereFog && cameraActs.length === 0) {
        atmosphereFog.density = fogDensity + 0.028 * cloudEnvelope;
      }
    }
    godRays?.update(elapsedSeconds, camera);
    volumetricFog?.update(currentProgress, elapsedSeconds);
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    godRays?.dispose();
    volumetricFog?.dispose();
    disposeSceneResources(scene);
  };

  const rig: ScrollCameraRig = {
    target,
    preset,
    scene,
    camera,
    world,
    globe,
    globePins,
    get targetProgress() {
      return targetProgress;
    },
    get currentProgress() {
      return currentProgress;
    },
    update,
    dispose
  };
  update(0, 0);
  return rig;
}

export function mountGlobePins(
  rig: ScrollCameraRig,
  container: HTMLElement,
  onPinClick?: (pin: GlobePinConfig) => void
): GlobePinOverlay {
  if (!rig.globe && rig.globePins.length > 0) {
    throw new TypeError("This camera rig does not contain a globe.");
  }

  const globe = rig.globe;
  const cameraPosition = new Vector3();
  const globeCenter = new Vector3();
  const pinPosition = new Vector3();
  const cameraDirection = new Vector3();
  const pinDirection = new Vector3();
  const screenPosition = new Vector3();
  const initialBounds = container.getBoundingClientRect();
  let containerWidth = initialBounds.width;
  let containerHeight = initialBounds.height;
  const cards = rig.globePins.map((pin) => {
    const anchor = globe?.getObjectByName(`globePin_${pin.id}`);
    if (!anchor) throw new Error(`Globe pin anchor not found: ${pin.id}`);
    const card = onPinClick
      ? document.createElement("button")
      : document.createElement("span");
    card.className = "globe-pin";
    card.textContent = pin.label;
    let handleClick: (() => void) | null = null;
    if (card instanceof HTMLButtonElement) {
      card.type = "button";
      card.setAttribute("aria-label", `Mostrar ${pin.label}`);
      handleClick = () => onPinClick?.(pin);
      card.addEventListener("click", handleClick);
    }
    Object.assign(card.style, {
      position: "absolute",
      padding: "0.3rem 0.55rem",
      border: "1px solid rgba(255,255,255,.25)",
      borderRadius: "999px",
      background: "rgba(10,20,35,.88)",
      color: "#fff",
      font: "600 12px/1.2 system-ui,sans-serif",
      whiteSpace: "nowrap",
      cursor: onPinClick ? "pointer" : "default",
      pointerEvents: onPinClick ? "auto" : "none",
      transform: "translate(-50%,-50%)"
    });
    container.append(card);
    return { anchor, card, handleClick };
  });
  const cardWidths = new Float32Array(cards.length);
  const cardHeights = new Float32Array(cards.length);
  const placedX = new Float32Array(cards.length);
  const placedY = new Float32Array(cards.length);
  const placed = new Uint8Array(cards.length);
  for (let index = 0; index < cards.length; index += 1) {
    const bounds = cards[index]!.card.getBoundingClientRect();
    cardWidths[index] = bounds.width;
    cardHeights[index] = bounds.height;
  }

  const update = (): void => {
    if (!globe) return;
    placed.fill(0);
    globe.updateWorldMatrix(true, true);
    rig.camera.updateMatrixWorld();
    rig.camera.getWorldPosition(cameraPosition);
    globe.getWorldPosition(globeCenter);
    cameraDirection.subVectors(cameraPosition, globeCenter);
    for (let index = 0; index < cards.length; index += 1) {
      const { anchor, card } = cards[index]!;
      anchor.getWorldPosition(pinPosition);
      pinDirection.subVectors(pinPosition, globeCenter);
      const onVisibleHemisphere = pinDirection.dot(cameraDirection) > 0;
      screenPosition.copy(pinPosition).project(rig.camera);
      const inViewport = screenPosition.z >= -1
        && screenPosition.z <= 1
        && screenPosition.x >= -1
        && screenPosition.x <= 1
        && screenPosition.y >= -1
        && screenPosition.y <= 1;
      const visible = onVisibleHemisphere && inViewport;
      card.hidden = !visible;
      anchor.visible = onVisibleHemisphere;
      if (visible) {
        const baseX = (screenPosition.x * 0.5 + 0.5) * containerWidth;
        const baseY = (-screenPosition.y * 0.5 + 0.5) * containerHeight;
        const width = cardWidths[index]!;
        const height = cardHeights[index]!;
        let x = baseX;
        let y = baseY;
        let attempt = 0;
        let overlaps = true;
        while (overlaps && attempt < cards.length * 2) {
          overlaps = false;
          for (let otherIndex = 0; otherIndex < index; otherIndex += 1) {
            if (!placed[otherIndex]) continue;
            const horizontalDistance = Math.abs(x - placedX[otherIndex]!);
            const verticalDistance = Math.abs(y - placedY[otherIndex]!);
            if (
              horizontalDistance < (width + cardWidths[otherIndex]!) / 2 + 6
              && verticalDistance < (height + cardHeights[otherIndex]!) / 2 + 4
            ) {
              overlaps = true;
              attempt += 1;
              const rows = Math.ceil(attempt / 2);
              const direction = attempt % 2 === 1 ? -1 : 1;
              y = baseY + direction * rows * (Math.max(height, cardHeights[otherIndex]!) + 5);
              y = Math.min(containerHeight - height / 2, Math.max(height / 2, y));
              break;
            }
          }
        }
        placedX[index] = x;
        placedY[index] = y;
        placed[index] = 1;
        card.style.left = `${x}px`;
        card.style.top = `${y}px`;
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
    for (let index = 0; index < cards.length; index += 1) {
      const { card, handleClick } = cards[index]!;
      if (handleClick && card instanceof HTMLButtonElement) {
        card.removeEventListener("click", handleClick);
      }
      card.remove();
    }
  };

  window.addEventListener("resize", refreshContainerBounds);
  update();
  return { update, dispose };
}

export function bindScrollProgress(
  rig: ScrollCameraRig,
  source: Window | HTMLElement,
  onProgress?: (progress: number) => void
): () => void {
  const isWindowSource = (value: Window | HTMLElement): value is Window => value === window;
  let desiredProgress = rig.targetProgress;
  let frameHandle: number | null = null;
  let lastFrameTime = 0;
  let disposed = false;

  const readProgress = (): number => {
    if (isWindowSource(source)) {
      const maximumScroll = document.documentElement.scrollHeight - window.innerHeight;
      return clampProgress(maximumScroll > 0 ? window.scrollY / maximumScroll : 0);
    }
    const internalTravel = source.scrollHeight - source.clientHeight;
    if (internalTravel > 0) {
      return clampProgress(source.scrollTop / internalTravel);
    }
    const bounds = source.getBoundingClientRect();
    const sectionTravel = bounds.height - window.innerHeight;
    return sectionTravel <= 0 ? 1 : clampProgress(-bounds.top / sectionTravel);
  };

  const renderFrame = (timestamp: number): void => {
    frameHandle = null;
    const dt = lastFrameTime === 0
      ? 1 / 60
      : Math.min(Math.max(0, (timestamp - lastFrameTime) / 1000), 0.1);
    lastFrameTime = timestamp;
    rig.update(desiredProgress, dt);
    if (Math.abs(rig.currentProgress - desiredProgress) > 0.0001 && !disposed) {
      frameHandle = window.requestAnimationFrame(renderFrame);
    } else {
      lastFrameTime = 0;
    }
  };

  const scheduleFrame = (): void => {
    if (frameHandle === null && !disposed) {
      frameHandle = window.requestAnimationFrame(renderFrame);
    }
  };

  const updateFromSource = (): void => {
    desiredProgress = readProgress();
    onProgress?.(desiredProgress);
    scheduleFrame();
  };

  source.addEventListener("scroll", updateFromSource, { passive: true });
  source.addEventListener("touchstart", updateFromSource, { passive: true });
  source.addEventListener("touchmove", updateFromSource, { passive: true });
  window.addEventListener("resize", updateFromSource);
  updateFromSource();

  return () => {
    if (disposed) return;
    disposed = true;
    source.removeEventListener("scroll", updateFromSource);
    source.removeEventListener("touchstart", updateFromSource);
    source.removeEventListener("touchmove", updateFromSource);
    window.removeEventListener("resize", updateFromSource);
    if (frameHandle !== null) window.cancelAnimationFrame(frameHandle);
    frameHandle = null;
  };
}
