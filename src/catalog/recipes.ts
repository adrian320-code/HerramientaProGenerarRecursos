import type { RenderTarget } from "../core/runtime.js";
import type { ProductShowcaseOptions } from "../modules/3d-asset-studio/index.js";
import type { LiquidLoaderOptions } from "../modules/liquid-loaders-ui/index.js";
import type { ScrollCameraRigOptions } from "../modules/scroll-camera-rig/index.js";

type TargetedOptions<T> = Omit<T, "target"> & { target: RenderTarget };

export interface RecipeToolCall<TName extends string, TArguments> {
  name: TName;
  arguments: TArguments;
}

interface VisualRecipeBase {
  title: string;
  description: string;
  compatibleTargets: readonly RenderTarget[];
  shaderPreset: {
    godRays: boolean;
    volumetricFog: boolean;
  };
  drawCallBudget: Record<RenderTarget, number>;
}

export interface ProductShowcaseRecipe extends VisualRecipeBase {
  id: "studio-hardware-showcase";
  configurations: Record<
    RenderTarget,
    RecipeToolCall<
      "generate_3d_product_showcase",
      TargetedOptions<ProductShowcaseOptions>
    >
  >;
}

export interface ScrollCameraRecipe extends VisualRecipeBase {
  id: "earth-odyssey-scrollytelling";
  configurations: Record<
    RenderTarget,
    RecipeToolCall<
      "generate_scroll_camera_scene",
      TargetedOptions<ScrollCameraRigOptions>
    >
  >;
}

export interface LiquidTransitionRecipe extends VisualRecipeBase {
  id: "liquid-wave-transition";
  configurations: Record<
    RenderTarget,
    RecipeToolCall<
      "generate_liquid_loader",
      TargetedOptions<LiquidLoaderOptions>
    >
  >;
}

export type VisualRecipe =
  | ProductShowcaseRecipe
  | ScrollCameraRecipe
  | LiquidTransitionRecipe;

const hardwareShowcaseOptions: Omit<ProductShowcaseOptions, "target"> = {
  theme: "dark-cyan",
  products: [{
    id: "gpu",
    name: "Graphics card",
    color: "#263746",
    rimColor: "#38bdf8",
    theme: "dark-cyan"
  }],
  productColor: "#263746",
  rimLightColor: "#38bdf8",
  lightIntensity: 2.4,
  addReflectiveFloor: true,
  addAmbientFog: true,
  fogColor: "#101827",
  fogDensity: 0.035,
  hotspots: [
    { id: "cooling", label: "Cooling system", position: [0.7, 0.35, 0.35] },
    { id: "power", label: "Power connectors", position: [-0.65, -0.2, 0.4] }
  ],
  enableGodRays: true,
  enableVolumetricFog: true
};

const earthActs: NonNullable<ScrollCameraRigOptions["acts"]> = [
  {
    id: "above-the-ridge",
    range: [0, 0.22],
    cameraPosition: [0, 0.35, 2.8],
    lookAt: [0, -0.85, 0],
    fogColor: "#172230",
    fogDensity: 0.045
  },
  {
    id: "through-the-clouds",
    range: [0.22, 0.5],
    cameraPosition: [2.5, 2.5, 4.5],
    lookAt: [0, -0.35, 0],
    fogColor: "#617b8d",
    fogDensity: 0.035
  },
  {
    id: "earth-reveal",
    range: [0.5, 0.78],
    cameraPosition: [-3.2, 5.7, 9],
    lookAt: [-0.4, 0.25, 0],
    fogColor: "#173149",
    fogDensity: 0.012
  },
  {
    id: "orbital-atlas",
    range: [0.78, 1],
    cameraPosition: [0, 3.2, 18],
    lookAt: [0, 0, 0],
    fogColor: "#08131f",
    fogDensity: 0.004
  }
];

const earthPins: NonNullable<ScrollCameraRigOptions["globePins"]> = [
  { id: "amazonas", label: "Amazonas", lat: -3, lon: -60 },
  { id: "andes", label: "Andes", lat: -13, lon: -72 },
  { id: "sahara", label: "Sahara", lat: 23, lon: 11 },
  { id: "himalaya", label: "Himalaya", lat: 28, lon: 84 }
];

const earthOdysseyOptions: Omit<ScrollCameraRigOptions, "target"> = {
  preset: "clouds-to-orbit",
  fov: 38,
  damping: 8,
  fogDensity: 0.008,
  globePins: earthPins,
  acts: earthActs,
  enableGodRays: true,
  enableVolumetricFog: true
};

const liquidTransitionOptions: Omit<LiquidLoaderOptions, "target"> = {
  color: "#27c2c7",
  secondaryColor: "#176c80",
  backgroundColor: "#101827",
  waveSpeed: 1,
  waveHeight: 18,
  logoText: "AURORA",
  targetLogoText: "DISCOVER",
  durationSeconds: 1.8,
  mode: "transition",
  origin: "icon-seed",
  autoStart: true
};

export const VISUAL_RECIPES: readonly VisualRecipe[] = [
  {
    id: "studio-hardware-showcase",
    title: "Studio Hardware Showcase",
    description: "Estudio de producto 3D con rim lights, reflejo, hotspots para acercamiento y giro de 360 grados.",
    compatibleTargets: ["web", "mobile"],
    shaderPreset: { godRays: true, volumetricFog: true },
    drawCallBudget: { web: 32, mobile: 24 },
    configurations: {
      web: {
        name: "generate_3d_product_showcase",
        arguments: { ...hardwareShowcaseOptions, target: "web" }
      },
      mobile: {
        name: "generate_3d_product_showcase",
        arguments: { ...hardwareShowcaseOptions, target: "mobile" }
      }
    }
  },
  {
    id: "earth-odyssey-scrollytelling",
    title: "Earth Odyssey Scrollytelling",
    description: "Recorrido de montaña a nubes y órbita con globo, pines geográficos y atmósfera por actos.",
    compatibleTargets: ["web", "mobile"],
    shaderPreset: { godRays: true, volumetricFog: true },
    drawCallBudget: { web: 48, mobile: 36 },
    configurations: {
      web: {
        name: "generate_scroll_camera_scene",
        arguments: { ...earthOdysseyOptions, target: "web" }
      },
      mobile: {
        name: "generate_scroll_camera_scene",
        arguments: { ...earthOdysseyOptions, target: "mobile" }
      }
    }
  },
  {
    id: "liquid-wave-transition",
    title: "Liquid Wave Transition",
    description: "Transición líquida SVG en tres fases Bézier que se expande desde el isotipo central.",
    compatibleTargets: ["web", "mobile"],
    shaderPreset: { godRays: false, volumetricFog: false },
    drawCallBudget: { web: 0, mobile: 0 },
    configurations: {
      web: {
        name: "generate_liquid_loader",
        arguments: { ...liquidTransitionOptions, target: "web" }
      },
      mobile: {
        name: "generate_liquid_loader",
        arguments: { ...liquidTransitionOptions, target: "mobile" }
      }
    }
  }
];

export function listRecipes(target?: RenderTarget): VisualRecipe[] {
  return target === undefined
    ? [...VISUAL_RECIPES]
    : VISUAL_RECIPES.filter((recipe) => recipe.compatibleTargets.includes(target));
}

export function getRecipeById(id: string): VisualRecipe | undefined {
  return VISUAL_RECIPES.find((recipe) => recipe.id === id);
}
