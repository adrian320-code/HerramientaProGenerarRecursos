import type { BlenderModelSpec } from "./blender-bridge.js";

const headbandPath: Array<[number, number, number]> = [
  [-1.03, 1.03, 0],
  [-1.16, 1.48, 0],
  [-0.98, 1.92, 0],
  [-0.5, 2.14, 0],
  [0, 2.2, 0],
  [0.5, 2.14, 0],
  [0.98, 1.92, 0],
  [1.16, 1.48, 0],
  [1.03, 1.03, 0]
];

const rgbRailPath: Array<[number, number, number]> = headbandPath.map(
  ([x, y]) => [x * 1.04, y + 0.045, 0.07]
);

const innerRailPath: Array<[number, number, number]> = headbandPath.map(
  ([x, y]) => [x * 0.97, y - 0.045, 0.09]
);

const parts: BlenderModelSpec["parts"] = [
  {
    id: "padded-headband",
    name: "Carbon weave padded headband",
    shape: "curve",
    materialId: "carbon-fiber",
    position: [0, 0, 0],
    points: headbandPath,
    curveRadius: 0.13,
    bevelSegments: 6
  },
  {
    id: "inner-headband-pad",
    name: "Soft leather inner headband pad",
    shape: "curve",
    materialId: "leather",
    position: [0, 0, 0.055],
    points: innerRailPath,
    curveRadius: 0.073,
    bevelSegments: 5
  },
  {
    id: "outer-rgb-rail",
    name: "Cyan to magenta RGB headband rail",
    shape: "curve",
    materialId: "rgb-gradient",
    position: [0, 0, 0],
    points: rgbRailPath,
    curveRadius: 0.027,
    bevelSegments: 5
  },
  {
    id: "secondary-rgb-rail",
    name: "Inner teal RGB headband rail",
    shape: "curve",
    materialId: "rgb-gradient",
    position: [0, 0, 0],
    points: innerRailPath,
    curveRadius: 0.019,
    bevelSegments: 4
  },
  {
    id: "headband-slider-left",
    name: "Left brushed metal headband slider",
    shape: "box",
    materialId: "brushed-metal",
    position: [-1.045, 0.99, 0],
    rotation: [0, 0, -0.08],
    scale: [0.12, 0.38, 0.12],
    bevelWidth: 0.045,
    bevelSegments: 4
  },
  {
    id: "headband-slider-right",
    name: "Right brushed metal headband slider",
    shape: "box",
    materialId: "brushed-metal",
    position: [1.045, 0.99, 0],
    rotation: [0, 0, 0.08],
    scale: [0.12, 0.38, 0.12],
    bevelWidth: 0.045,
    bevelSegments: 4
  },
  {
    id: "yoke-left",
    name: "Left brushed aluminum ear cup yoke",
    shape: "curve",
    materialId: "brushed-metal",
    position: [0, 0, 0],
    points: [
      [-1.08, 1.08, 0.04],
      [-1.24, 0.87, 0.06],
      [-1.25, 0.48, 0.06],
      [-1.1, 0.25, 0.08]
    ],
    curveRadius: 0.043,
    bevelSegments: 5
  },
  {
    id: "yoke-right",
    name: "Right brushed aluminum ear cup yoke",
    shape: "curve",
    materialId: "brushed-metal",
    position: [0, 0, 0],
    points: [
      [1.08, 1.08, 0.04],
      [1.24, 0.87, 0.06],
      [1.25, 0.48, 0.06],
      [1.1, 0.25, 0.08]
    ],
    curveRadius: 0.043,
    bevelSegments: 5
  },
  {
    id: "left-earcup-housing",
    name: "Left matte black ear cup housing",
    shape: "uv-sphere",
    materialId: "rubber",
    position: [-1.05, 0.55, 0.02],
    scale: [0.49, 0.62, 0.3]
  },
  {
    id: "right-earcup-housing",
    name: "Right matte black ear cup housing",
    shape: "uv-sphere",
    materialId: "rubber",
    position: [1.05, 0.55, 0.02],
    scale: [0.49, 0.62, 0.3]
  },
  {
    id: "left-leather-cushion",
    name: "Left oval leather cushion",
    shape: "torus",
    materialId: "leather",
    position: [-1.05, 0.55, 0.25],
    scale: [0.74, 0.84, 0.46]
  },
  {
    id: "right-leather-cushion",
    name: "Right oval leather cushion",
    shape: "torus",
    materialId: "leather",
    position: [1.05, 0.55, 0.25],
    scale: [0.74, 0.84, 0.46]
  },
  {
    id: "left-inner-mesh",
    name: "Left acoustic mesh driver",
    shape: "uv-sphere",
    materialId: "acoustic-mesh",
    position: [-1.05, 0.55, 0.34],
    scale: [0.34, 0.43, 0.06]
  },
  {
    id: "right-inner-mesh",
    name: "Right acoustic mesh driver",
    shape: "uv-sphere",
    materialId: "acoustic-mesh",
    position: [1.05, 0.55, 0.34],
    scale: [0.34, 0.43, 0.06]
  },
  {
    id: "left-rgb-shell",
    name: "Left gradient RGB ear cup shell",
    shape: "uv-sphere",
    materialId: "rgb-gradient",
    position: [-1.05, 0.55, 0.42],
    rotation: [0, 0.24, 0],
    scale: [0.42, 0.54, 0.11]
  },
  {
    id: "right-rgb-shell",
    name: "Right gradient RGB ear cup shell",
    shape: "uv-sphere",
    materialId: "rgb-gradient",
    position: [1.05, 0.55, 0.42],
    rotation: [0, -0.12, 0],
    scale: [0.42, 0.54, 0.11]
  },
  {
    id: "left-shell-rim",
    name: "Left precision brushed shell rim",
    shape: "torus",
    materialId: "brushed-metal",
    position: [-1.05, 0.55, 0.48],
    scale: [0.53, 0.65, 0.09]
  },
  {
    id: "right-shell-rim",
    name: "Right precision brushed shell rim",
    shape: "torus",
    materialId: "brushed-metal",
    position: [1.05, 0.55, 0.48],
    scale: [0.53, 0.65, 0.09]
  },
  {
    id: "left-shell-led",
    name: "Left cyan RGB shell accent",
    shape: "torus",
    materialId: "rgb-gradient",
    position: [-1.05, 0.55, 0.55],
    scale: [0.47, 0.59, 0.035]
  },
  {
    id: "right-shell-led",
    name: "Right magenta RGB shell accent",
    shape: "torus",
    materialId: "rgb-gradient",
    position: [1.05, 0.55, 0.55],
    scale: [0.47, 0.59, 0.035]
  },
  {
    id: "left-yoke-bolt",
    name: "Left yoke pivot fastener",
    shape: "cylinder",
    materialId: "brushed-metal",
    position: [-1.22, 0.88, 0.11],
    rotation: [Math.PI / 2, 0, 0],
    scale: [0.085, 0.085, 0.035],
    bevelWidth: 0.012,
    bevelSegments: 3
  },
  {
    id: "right-yoke-bolt",
    name: "Right yoke pivot fastener",
    shape: "cylinder",
    materialId: "brushed-metal",
    position: [1.22, 0.88, 0.11],
    rotation: [Math.PI / 2, 0, 0],
    scale: [0.085, 0.085, 0.035],
    bevelWidth: 0.012,
    bevelSegments: 3
  }
];

export const RGB_HEADPHONES_MODEL: BlenderModelSpec = {
  name: "PD1 RGB gaming headphones",
  materials: [
    {
      id: "carbon-fiber",
      baseColor: "#25282b",
      roughness: 0.34,
      metallic: 0.25,
      pattern: "carbon-fiber"
    },
    {
      id: "leather",
      baseColor: "#171819",
      roughness: 0.64,
      metallic: 0.02,
      pattern: "leather"
    },
    {
      id: "acoustic-mesh",
      baseColor: "#34383c",
      roughness: 0.82,
      metallic: 0.05,
      pattern: "acoustic-mesh"
    },
    {
      id: "brushed-metal",
      baseColor: "#aaa6a2",
      roughness: 0.29,
      metallic: 0.82,
      pattern: "brushed-metal"
    },
    {
      id: "rubber",
      baseColor: "#111315",
      roughness: 0.48,
      metallic: 0.12
    },
    {
      id: "rgb-gradient",
      baseColor: "#ffffff",
      roughness: 0.22,
      metallic: 0.18,
      pattern: "rgb-gradient",
      emissionStrength: 1.05
    },
  ],
  parts
};
