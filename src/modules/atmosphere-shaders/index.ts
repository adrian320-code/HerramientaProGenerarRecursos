import {
  AdditiveBlending,
  BufferGeometry,
  Camera,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  ShaderMaterial,
  Vector3
} from "three";
import type { RenderTarget } from "../../core/runtime.js";

export interface GodRaysRigOptions {
  target: RenderTarget;
  color?: string;
  intensity?: number;
  rayCount?: number;
}

export interface VolumetricFogLayerOptions {
  target: RenderTarget;
  color?: string;
  density?: number;
  heightFalloff?: number;
}

export interface GodRaysRig {
  group: Group;
  update(elapsedSeconds: number, camera: Camera): void;
  dispose(): void;
}

export interface VolumetricFogLayer {
  group: Group;
  update(progress: number, elapsedSeconds: number): void;
  setAtmosphere(color: Color, density: number): void;
  dispose(): void;
}

const GOD_RAYS_VERTEX_SHADER = `
attribute float aSeed;
varying vec2 vUv;
varying float vSeed;
varying vec3 vWorldPosition;
varying vec3 vWorldNormal;

void main() {
  vUv = uv;
  vSeed = aSeed;

  vec3 taperedPosition = position;
  taperedPosition.x *= mix(1.0, 0.12, uv.y);
  vec4 worldPosition = modelMatrix * vec4(taperedPosition, 1.0);
  vWorldPosition = worldPosition.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

const GOD_RAYS_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uTime;
uniform float uDistanceFade;
varying vec2 vUv;
varying float vSeed;
varying vec3 vWorldPosition;
varying vec3 vWorldNormal;

float hashNoise(vec2 point) {
  return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453);
}

float smoothNoise(vec2 point) {
  vec2 cell = floor(point);
  vec2 blend = fract(point);
  blend = blend * blend * (3.0 - 2.0 * blend);
  float lower = mix(hashNoise(cell), hashNoise(cell + vec2(1.0, 0.0)), blend.x);
  float upper = mix(hashNoise(cell + vec2(0.0, 1.0)), hashNoise(cell + vec2(1.0, 1.0)), blend.x);
  return mix(lower, upper, blend.y);
}

void main() {
  float edgeFade = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x));
  float fresnel = pow(
    1.0 - abs(dot(normalize(vWorldNormal), normalize(cameraPosition - vWorldPosition))),
    2.0
  );
  float noise = smoothNoise(vUv * vec2(4.0, 3.0) + vec2(uTime * 0.035, -uTime * 0.02 + vSeed));
  float pulse = 0.9 + 0.1 * sin(uTime * 0.65 + vSeed * 6.2831853);
  float alpha = uIntensity
    * uDistanceFade
    * edgeFade
    * (0.6 + 0.4 * fresnel)
    * (0.55 + 0.45 * noise)
    * pulse
    * (1.0 - 0.2 * vUv.y);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(uColor, min(alpha, 0.85));
}
`;

const FOG_VERTEX_SHADER = `
varying vec2 vUv;
varying float vAltitude;

void main() {
  vUv = uv;
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vAltitude = worldPosition.y;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

const FOG_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uDensity;
uniform float uHeightFalloff;
uniform float uProgress;
uniform float uTime;
uniform float uLayer;
varying vec2 vUv;
varying float vAltitude;

float hashNoise(vec2 point) {
  return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453);
}

float smoothNoise(vec2 point) {
  vec2 cell = floor(point);
  vec2 blend = fract(point);
  blend = blend * blend * (3.0 - 2.0 * blend);
  float lower = mix(hashNoise(cell), hashNoise(cell + vec2(1.0, 0.0)), blend.x);
  float upper = mix(hashNoise(cell + vec2(0.0, 1.0)), hashNoise(cell + vec2(1.0, 1.0)), blend.x);
  return mix(lower, upper, blend.y);
}

void main() {
  vec2 centeredUv = (vUv - 0.5) * 2.0;
  float radialFade = 1.0 - smoothstep(0.18, 1.0, length(centeredUv));
  float altitudeFade = exp(-max(vAltitude, 0.0) * uHeightFalloff);
  float progressFade = mix(0.4, 1.0, smoothstep(0.0, 0.72, uProgress));
  float noise = smoothNoise(vUv * 5.0 + vec2(uTime * 0.018, uLayer * 0.31));
  float alpha = uDensity
    * altitudeFade
    * progressFade
    * (0.65 + 0.35 * noise)
    * (0.3 + 0.7 * radialFade);
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(uColor, min(alpha, 0.24));
}
`;

export function createGodRaysRig(options: GodRaysRigOptions): GodRaysRig {
  assertTarget(options.target);
  const color = options.color ?? "#f6d39a";
  assertHexColor(color, "color");
  const intensity = options.intensity ?? 0.55;
  if (!Number.isFinite(intensity) || intensity < 0 || intensity > 5) {
    throw new RangeError("God ray intensity must be between 0 and 5.");
  }

  const requestedRayCount = options.rayCount ?? (options.target === "mobile" ? 3 : 7);
  if (!Number.isInteger(requestedRayCount) || requestedRayCount < 1 || requestedRayCount > 16) {
    throw new RangeError("rayCount must be an integer between 1 and 16.");
  }
  const rayCount = options.target === "mobile"
    ? Math.min(requestedRayCount, 3)
    : requestedRayCount;
  const geometry = createRaysGeometry(rayCount);
  const material = new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(color) },
      uIntensity: { value: intensity },
      uTime: { value: 0 },
      uDistanceFade: { value: 1 }
    },
    vertexShader: GOD_RAYS_VERTEX_SHADER,
    fragmentShader: GOD_RAYS_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    toneMapped: false
  });
  const group = new Group();
  group.name = "god-rays-rig";
  group.position.set(0, 4, 0);
  group.add(new Mesh(geometry, material));

  const cameraPosition = new Vector3();
  const rigPosition = new Vector3();
  let disposed = false;

  const update = (elapsedSeconds: number, camera: Camera): void => {
    if (disposed) return;
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
      throw new RangeError("elapsedSeconds must be finite and non-negative.");
    }
    if (!camera || typeof camera.getWorldPosition !== "function") {
      throw new TypeError("A Three.js camera is required to update god rays.");
    }
    camera.getWorldPosition(cameraPosition);
    group.getWorldPosition(rigPosition);
    const distance = cameraPosition.distanceTo(rigPosition);
    material.uniforms.uTime!.value = elapsedSeconds;
    material.uniforms.uDistanceFade!.value = 1 - clamp01((distance - 12) / 48);
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    group.parent?.remove(group);
    geometry.dispose();
    material.dispose();
    group.clear();
  };

  return { group, update, dispose };
}

export function createVolumetricFogLayer(options: VolumetricFogLayerOptions): VolumetricFogLayer {
  assertTarget(options.target);
  const color = options.color ?? "#a9c5d8";
  assertHexColor(color, "color");
  const density = options.density ?? 0.055;
  const heightFalloff = options.heightFalloff ?? 0.16;
  if (!Number.isFinite(density) || density < 0 || density > 0.2) {
    throw new RangeError("Fog density must be between 0 and 0.2.");
  }
  if (!Number.isFinite(heightFalloff) || heightFalloff < 0 || heightFalloff > 5) {
    throw new RangeError("Fog heightFalloff must be between 0 and 5.");
  }

  const mobile = options.target === "mobile";
  const layerCount = mobile ? 2 : 4;
  const planeSize = mobile ? 24 : 36;
  const geometry = new PlaneGeometry(planeSize, planeSize, 1, 1);
  const group = new Group();
  group.name = "volumetric-fog-layer";
  const materials: ShaderMaterial[] = [];

  for (let index = 0; index < layerCount; index += 1) {
    const material = new ShaderMaterial({
      uniforms: {
        uColor: { value: new Color(color) },
        uDensity: { value: density },
        uHeightFalloff: { value: heightFalloff },
        uProgress: { value: 0 },
        uTime: { value: 0 },
        uLayer: { value: index }
      },
      vertexShader: FOG_VERTEX_SHADER,
      fragmentShader: FOG_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: NormalBlending,
      toneMapped: false
    });
    const layer = new Mesh(geometry, material);
    layer.name = `volumetric-fog-${index + 1}`;
    layer.rotation.x = -Math.PI / 2;
    layer.position.y = index * (mobile ? 2.4 : 2);
    layer.renderOrder = 1;
    group.add(layer);
    materials.push(material);
  }

  let disposed = false;
  const update = (progress: number, elapsedSeconds: number): void => {
    if (disposed) return;
    if (!Number.isFinite(progress)) throw new TypeError("progress must be finite.");
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
      throw new RangeError("elapsedSeconds must be finite and non-negative.");
    }
    const normalizedProgress = clamp01(progress);
    for (let index = 0; index < materials.length; index += 1) {
      const uniforms = materials[index]!.uniforms;
      uniforms.uProgress!.value = normalizedProgress;
      uniforms.uTime!.value = elapsedSeconds;
    }
  };

  const setAtmosphere = (atmosphereColor: Color, atmosphereDensity: number): void => {
    if (disposed) return;
    if (!Number.isFinite(atmosphereDensity) || atmosphereDensity < 0 || atmosphereDensity > 0.2) {
      throw new RangeError("Fog density must be between 0 and 0.2.");
    }
    for (let index = 0; index < materials.length; index += 1) {
      const uniforms = materials[index]!.uniforms;
      (uniforms.uColor!.value as Color).copy(atmosphereColor);
      uniforms.uDensity!.value = atmosphereDensity;
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    group.parent?.remove(group);
    geometry.dispose();
    for (let index = 0; index < materials.length; index += 1) {
      materials[index]!.dispose();
    }
    group.clear();
    materials.length = 0;
  };

  return { group, update, setAtmosphere, dispose };
}

function createRaysGeometry(rayCount: number): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const seeds: number[] = [];
  const indices: number[] = [];
  const width = 2.1;
  const length = 9;

  for (let rayIndex = 0; rayIndex < rayCount; rayIndex += 1) {
    const baseIndex = rayIndex * 4;
    const offsetX = (rayIndex - (rayCount - 1) / 2) * 0.38;
    const angle = ((rayIndex / Math.max(1, rayCount - 1)) - 0.5) * 0.3;
    const cosAngle = Math.cos(angle);
    const sinAngle = Math.sin(angle);
    const seed = rayIndex * 0.6180339;
    const vertices: ReadonlyArray<readonly [number, number, number, number]> = [
      [-width / 2, -length / 2, 0, 0],
      [width / 2, -length / 2, 1, 0],
      [-width / 2, length / 2, 0, 1],
      [width / 2, length / 2, 1, 1]
    ];

    for (const [x, y, u, v] of vertices) {
      positions.push(
        x * cosAngle - y * sinAngle + offsetX,
        x * sinAngle + y * cosAngle,
        rayIndex % 2 === 0 ? 0 : 0.08
      );
      uvs.push(u, v);
      seeds.push(seed);
    }
    indices.push(baseIndex, baseIndex + 1, baseIndex + 2, baseIndex + 2, baseIndex + 1, baseIndex + 3);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("aSeed", new Float32BufferAttribute(seeds, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function assertHexColor(value: string, name: string): void {
  if (!/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value)) {
    throw new TypeError(`${name} must be a 3- or 6-digit hexadecimal color.`);
  }
}

function assertTarget(target: RenderTarget): void {
  if (target !== "web" && target !== "mobile") {
    throw new TypeError('target must be "web" or "mobile".');
  }
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
