import { z } from "zod";
import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema
} from "@modelcontextprotocol/sdk/types.js";
import { getRecipeById, listRecipes } from "../catalog/recipes.js";
import {
  auditGlbBuffer,
  createProductShowcase,
  optimizeGlbBuffer
} from "../modules/3d-asset-studio/index.js";
import {
  createBlenderModelScript,
  runBlenderHeadless
} from "../modules/3d-asset-studio/blender-bridge.js";
import type { BlenderModelSpec } from "../modules/3d-asset-studio/blender-bridge.js";
import { RGB_HEADPHONES_MODEL } from "../modules/3d-asset-studio/headphones-rgb.js";
import { generateLiquidLoader } from "../modules/liquid-loaders-ui/index.js";
import { createScrollCameraRig } from "../modules/scroll-camera-rig/index.js";
import { extractVideoFrames, probeVideo } from "../modules/video-inspector/index.js";
import { resolveWorkspaceFilePath, resolveWorkspaceOutputPath } from "../core/workspace-files.js";

const hexColorSchema = z.string().regex(
  /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i,
  "Expected a hexadecimal color."
);
const targetSchema = z.enum(["web", "mobile"]).default("web");
const studioThemeSchema = z.enum(["dark-crimson", "dark-cyan", "light-studio"]);
const presentationPresetSchema = z.enum([
  "three-quarter-hero",
  "floating-tilt",
  "pedestal-flat"
]);
const atmosphereColorSchema = z.string().regex(
  /^#(?:[\da-f]{3}|[\da-f]{6})$/i,
  "Expected a 3- or 6-digit hexadecimal color."
);

const liquidLoaderSchema = z.object({
  target: targetSchema,
  color: hexColorSchema.default("#27c2c7"),
  backgroundColor: hexColorSchema.default("#101827"),
  secondaryColor: hexColorSchema.optional(),
  waveSpeed: z.number().min(0.1).max(5).default(1),
  waveHeight: z.number().min(4).max(45).default(18),
  logoText: z.string().max(120).default("Marca"),
  targetLogoText: z.string().max(120).optional(),
  logoSvg: z.string().max(100_000).optional(),
  mode: z.enum(["loop", "transition"]).default("transition"),
  origin: z.enum(["bottom", "top", "center", "icon-seed"]).default("bottom"),
  autoStart: z.boolean().default(true),
  durationSeconds: z.number().min(0.4).max(10).default(1.8)
}).strict();

const hotspotSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().min(1).max(120),
  position: z.tuple([z.number(), z.number(), z.number()]),
  productId: z.string().min(1).max(80).optional(),
  visibleRange: z.tuple([
    z.number().min(0).max(1),
    z.number().min(0).max(1)
  ]).optional()
}).strict();

const showcaseProductSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  color: hexColorSchema,
  rimColor: hexColorSchema,
  theme: studioThemeSchema.optional(),
  presentationPreset: presentationPresetSchema.optional()
}).strict();

const productShowcaseSchema = z.object({
  recipeId: z.string().min(1).max(80).optional(),
  target: targetSchema,
  theme: studioThemeSchema.optional(),
  presentationPreset: presentationPresetSchema.optional(),
  products: z.array(showcaseProductSchema).min(1).max(12).optional(),
  productColor: hexColorSchema.default("#d9e2f2"),
  rimLightColor: hexColorSchema.default("#38bdf8"),
  lightIntensity: z.number().min(0).max(10).default(2),
  addReflectiveFloor: z.boolean().default(true),
  addAmbientFog: z.boolean().default(true),
  fogColor: hexColorSchema.default("#111827"),
  fogDensity: z.number().min(0).max(0.2).default(0.035),
  hotspots: z.array(hotspotSchema).max(30).optional(),
  enableGodRays: z.boolean().default(false),
  enableVolumetricFog: z.boolean().default(false)
}).strict();

const vectorSchema = z.tuple([z.number(), z.number(), z.number()]);
const blenderMaterialSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  baseColor: z.string().regex(/^#(?:[\da-f]{3}|[\da-f]{6})$/i),
  roughness: z.number().finite().min(0).max(1),
  metallic: z.number().finite().min(0).max(1),
  pattern: z.enum([
    "plain",
    "carbon-fiber",
    "leather",
    "acoustic-mesh",
    "brushed-metal",
    "rgb-gradient"
  ]).optional(),
  emissionColor: z.string().regex(/^#(?:[\da-f]{3}|[\da-f]{6})$/i).optional(),
  emissionStrength: z.number().finite().min(0).max(10).optional()
}).strict();
const blenderPartSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  name: z.string().min(1).max(120),
  shape: z.enum(["box", "uv-sphere", "cylinder", "torus", "curve"]),
  materialId: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  position: vectorSchema,
  rotation: vectorSchema.optional(),
  scale: vectorSchema.optional(),
  points: z.array(vectorSchema).min(2).max(64).optional(),
  curveRadius: z.number().finite().gt(0).max(2).optional(),
  bevelWidth: z.number().finite().min(0).max(1).optional(),
  bevelSegments: z.number().int().min(1).max(8).optional(),
  smooth: z.boolean().optional()
}).strict();
const blenderModelSchema = z.object({
  name: z.string().min(1).max(120),
  materials: z.array(blenderMaterialSchema).min(1).max(32),
  parts: z.array(blenderPartSchema).min(1).max(300)
}).strict();
const generateGlbWithBlenderSchema = z.object({
  model: blenderModelSchema.optional(),
  sourceImagePath: z.string().min(1).max(4096)
    .describe("Image path inside the workspace for the locally configured Image-to-3D command.")
    .optional(),
  outputGlbName: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/)
    .default("headphones-rgb"),
  target: targetSchema,
  maxTriangles: z.number().int().min(100).max(24_000).optional()
}).strict();
const cameraActSchema = z.object({
  id: z.string().min(1).max(80),
  range: z.tuple([z.number().finite().min(0).max(1), z.number().finite().min(0).max(1)]),
  cameraPosition: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]),
  lookAt: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]),
  fogColor: atmosphereColorSchema.optional(),
  fogDensity: z.number().finite().min(0).max(0.2).optional()
}).strict();
const globePinSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().min(1).max(120),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180)
}).strict();

const scrollCameraSchema = z.object({
  recipeId: z.string().min(1).max(80).optional(),
  target: targetSchema,
  preset: z.enum(["product-detail", "clouds-to-orbit"]).default("product-detail"),
  startPosition: vectorSchema.optional(),
  endPosition: vectorSchema.optional(),
  startLookAt: vectorSchema.optional(),
  endLookAt: vectorSchema.optional(),
  fov: z.number().gt(0).lt(180).default(38),
  damping: z.number().min(0).max(100).default(8),
  fogDensity: z.number().min(0).max(0.2).default(0.008),
  globePins: z.array(globePinSchema).max(100).optional(),
  acts: z.array(cameraActSchema).min(1).max(32).optional(),
  enableGodRays: z.boolean().default(false),
  enableVolumetricFog: z.boolean().default(false)
}).strict();

const listVisualRecipesSchema = z.object({
  target: z.enum(["web", "mobile"]).optional()
}).strict();

const probeVideoSchema = z.object({
  filePath: z.string().min(1).max(4096)
}).strict();

const extractVideoFramesSchema = z.object({
  filePath: z.string().min(1).max(4096),
  startSeconds: z.number().finite().nonnegative().optional(),
  endSeconds: z.number().finite().nonnegative().optional(),
  maxFrames: z.number().int().min(1).max(8).optional(),
  width: z.number().int().min(1).max(640).optional()
}).strict();
const optimizeGlbAssetSchema = z.object({
  filePath: z.string().min(1).max(4096),
  outputPath: z.string().min(1).max(4096).optional(),
  target: z.enum(["web", "mobile"]).default("web")
}).strict();

type LiquidLoaderInput = z.infer<typeof liquidLoaderSchema>;
type ProductShowcaseInput = z.infer<typeof productShowcaseSchema>;
type ScrollCameraInput = z.infer<typeof scrollCameraSchema>;
type ProductShowcaseOptionsInput = Omit<ProductShowcaseInput, "recipeId">;
type ScrollCameraOptionsInput = Omit<ScrollCameraInput, "recipeId">;

function toBlenderModelSpec(model: z.infer<typeof blenderModelSchema>): BlenderModelSpec {
  return {
    name: model.name,
    materials: model.materials.map((material) => ({
      id: material.id,
      baseColor: material.baseColor,
      roughness: material.roughness,
      metallic: material.metallic,
      ...(material.pattern === undefined ? {} : { pattern: material.pattern }),
      ...(material.emissionColor === undefined ? {} : { emissionColor: material.emissionColor }),
      ...(material.emissionStrength === undefined
        ? {}
        : { emissionStrength: material.emissionStrength })
    })),
    parts: model.parts.map((part) => ({
      id: part.id,
      name: part.name,
      shape: part.shape,
      materialId: part.materialId,
      position: part.position,
      ...(part.rotation === undefined ? {} : { rotation: part.rotation }),
      ...(part.scale === undefined ? {} : { scale: part.scale }),
      ...(part.points === undefined ? {} : { points: part.points }),
      ...(part.curveRadius === undefined ? {} : { curveRadius: part.curveRadius }),
      ...(part.bevelWidth === undefined ? {} : { bevelWidth: part.bevelWidth }),
      ...(part.bevelSegments === undefined ? {} : { bevelSegments: part.bevelSegments }),
      ...(part.smooth === undefined ? {} : { smooth: part.smooth })
    }))
  };
}

const server = new Server(
  { name: "herramienta-pro-generar-recursos", version: "0.1.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "list_visual_recipes",
      description: "Lista recetas visuales probadas, presupuestos y parámetros recomendados para generar cada recurso.",
      inputSchema: z.toJSONSchema(listVisualRecipesSchema, { io: "input" })
    },
    {
      name: "generate_liquid_loader",
      description: "Genera una transición líquida autocontenida para navegador o WebView móvil.",
      inputSchema: z.toJSONSchema(liquidLoaderSchema, { io: "input" })
    },
    {
      name: "generate_3d_product_showcase",
      description: "Genera un estudio 3D con hotspots, rayos crepusculares y capas de niebla volumétrica opcionales.",
      inputSchema: z.toJSONSchema(productShowcaseSchema, { io: "input" })
    },
    {
      name: "generate_scroll_camera_scene",
      description: "Genera una escena de cámara con actos interpolados, pines de globo y efectos atmosféricos opcionales.",
      inputSchema: z.toJSONSchema(scrollCameraSchema, { io: "input" })
    },
    {
      name: "generate_glb_with_blender",
      description: "Genera un GLB optimizado desde una receta declarativa Blender o desde una imagen usando un motor local configurado con IMAGE_TO_3D_CMD; no acepta código Python arbitrario.",
      inputSchema: z.toJSONSchema(generateGlbWithBlenderSchema, { io: "input" })
    },
    {
      name: "probe_video",
      description: "Inspecciona un video dentro del workspace y devuelve metadatos y timestamps de keyframes sugeridos.",
      inputSchema: z.toJSONSchema(probeVideoSchema, { io: "input" })
    },
    {
      name: "extract_video_frames",
      description: "Extrae hasta 8 fotogramas JPEG de un video del workspace y los devuelve como imágenes.",
      inputSchema: z.toJSONSchema(extractVideoFramesSchema, { io: "input" })
    },
    {
      name: "optimize_glb_asset",
      description: "Audita mallas, vértices y triángulos, y optimiza un GLB del workspace sin sobrescribir el original.",
      inputSchema: z.toJSONSchema(optimizeGlbAssetSchema, { io: "input" })
    }
  ]
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    switch (request.params.name) {
      case "list_visual_recipes": {
        const { target } = listVisualRecipesSchema.parse(request.params.arguments ?? {});
        const recipes = listRecipes(target);
        const recommendedToolCalls = recipes.flatMap((recipe) => {
          const targets = target === undefined
            ? recipe.compatibleTargets
            : recipe.compatibleTargets.filter((compatibleTarget) => compatibleTarget === target);
          return targets.map((compatibleTarget) => {
            const invocation = recipe.configurations[compatibleTarget];
            return {
              recipeId: recipe.id,
              target: compatibleTarget,
              name: invocation.name,
              arguments: invocation.name === "generate_liquid_loader"
                ? invocation.arguments
                : { ...invocation.arguments, recipeId: recipe.id }
            };
          });
        });
        return structuredToolResult({ recipes, recommendedToolCalls });
      }
      case "generate_liquid_loader": {
        const configuration = liquidLoaderSchema.parse(request.params.arguments ?? {});
        const result = generateLiquidLoader({
          target: configuration.target,
          color: configuration.color,
          backgroundColor: configuration.backgroundColor,
          waveSpeed: configuration.waveSpeed,
          waveHeight: configuration.waveHeight,
          logoText: configuration.logoText,
          mode: configuration.mode,
          origin: configuration.origin,
          autoStart: configuration.autoStart,
          durationSeconds: configuration.durationSeconds,
          ...(configuration.secondaryColor === undefined ? {} : { secondaryColor: configuration.secondaryColor }),
          ...(configuration.targetLogoText === undefined ? {} : { targetLogoText: configuration.targetLogoText }),
          ...(configuration.logoSvg === undefined ? {} : { logoSvg: configuration.logoSvg })
        });
        return structuredToolResult({
          configuration,
          contentType: result.contentType,
          markup: result.markup
        });
      }
      case "generate_3d_product_showcase": {
        const rawArguments = request.params.arguments ?? {};
        const parsedConfiguration = productShowcaseSchema.parse(rawArguments);
        const { recipeId, ...providedOptions } = parsedConfiguration;
        const configuration = recipeId === undefined
          ? providedOptions
          : resolveProductShowcaseRecipe(recipeId, providedOptions, rawArguments);
        const products = configuration.products?.map((item) => ({
          id: item.id,
          name: item.name,
          color: item.color,
          rimColor: item.rimColor,
          ...(item.theme === undefined ? {} : { theme: item.theme }),
          ...(item.presentationPreset === undefined
            ? {}
            : { presentationPreset: item.presentationPreset })
        }));
        const hotspots = configuration.hotspots?.map((item) => ({
          id: item.id,
          label: item.label,
          position: item.position,
          ...(item.productId === undefined ? {} : { productId: item.productId }),
          ...(item.visibleRange === undefined ? {} : { visibleRange: item.visibleRange })
        }));
        const showcase = createProductShowcase({
          target: configuration.target,
          ...(configuration.presentationPreset === undefined
            ? {}
            : { presentationPreset: configuration.presentationPreset }),
          ...(configuration.theme === undefined ? {} : { theme: configuration.theme }),
          ...(products === undefined ? {} : { products }),
          productColor: configuration.productColor,
          rimLightColor: configuration.rimLightColor,
          lightIntensity: configuration.lightIntensity,
          addReflectiveFloor: configuration.addReflectiveFloor,
          addAmbientFog: configuration.addAmbientFog,
          fogColor: configuration.fogColor,
          fogDensity: configuration.fogDensity,
          enableGodRays: configuration.enableGodRays,
          enableVolumetricFog: configuration.enableVolumetricFog,
          ...(hotspots === undefined ? {} : { hotspots })
        });
        try {
          return structuredToolResult({
            ...(recipeId === undefined ? {} : { recipeId }),
            configuration,
            scene: {
              camera: { fov: showcase.camera.fov, position: showcase.camera.position.toArray() },
              productRoot: showcase.product.type,
              hotspots: showcase.hotspots
            },
            integrationSnippet: createShowcaseSnippet(configuration)
          });
        } finally {
          showcase.dispose();
        }
      }
      case "generate_scroll_camera_scene": {
        const rawArguments = request.params.arguments ?? {};
        const parsedConfiguration = scrollCameraSchema.parse(rawArguments);
        const { recipeId, ...providedOptions } = parsedConfiguration;
        const configuration = recipeId === undefined
          ? providedOptions
          : resolveScrollCameraRecipe(recipeId, providedOptions, rawArguments);
        const acts = configuration.acts?.map((act) => ({
          id: act.id,
          range: act.range,
          cameraPosition: act.cameraPosition,
          lookAt: act.lookAt,
          ...(act.fogColor === undefined ? {} : { fogColor: act.fogColor }),
          ...(act.fogDensity === undefined ? {} : { fogDensity: act.fogDensity })
        }));
        const rig = createScrollCameraRig({
          target: configuration.target,
          preset: configuration.preset,
          fov: configuration.fov,
          damping: configuration.damping,
          fogDensity: configuration.fogDensity,
          enableGodRays: configuration.enableGodRays,
          enableVolumetricFog: configuration.enableVolumetricFog,
          ...(configuration.startPosition === undefined ? {} : { startPosition: configuration.startPosition }),
          ...(configuration.endPosition === undefined ? {} : { endPosition: configuration.endPosition }),
          ...(configuration.startLookAt === undefined ? {} : { startLookAt: configuration.startLookAt }),
          ...(configuration.endLookAt === undefined ? {} : { endLookAt: configuration.endLookAt }),
          ...(configuration.globePins === undefined ? {} : { globePins: configuration.globePins }),
          ...(acts === undefined ? {} : { acts })
        });
        try {
          return structuredToolResult({
            ...(recipeId === undefined ? {} : { recipeId }),
            configuration,
            scene: {
              preset: rig.preset,
              cameraFov: rig.camera.fov,
              startPosition: rig.camera.position.toArray(),
              globePins: rig.globePins
            },
            integrationSnippet: createScrollSnippet(configuration)
          });
        } finally {
          rig.dispose();
        }
      }
      case "generate_glb_with_blender": {
        const configuration = generateGlbWithBlenderSchema.parse(
          request.params.arguments ?? {}
        );
        if (configuration.model && configuration.sourceImagePath) {
          throw new TypeError("Provide either model or sourceImagePath, not both.");
        }
        const sourceImagePath = configuration.sourceImagePath === undefined
          ? undefined
          : await resolveWorkspaceFilePath(configuration.sourceImagePath, "Image");
        if (
          sourceImagePath !== undefined &&
          !/\.(?:png|jpe?g|webp|bmp)$/i.test(sourceImagePath)
        ) {
          throw new TypeError("sourceImagePath must point to a PNG, JPEG, WebP, or BMP image.");
        }
        const modelInput = sourceImagePath === undefined
          ? configuration.model ?? RGB_HEADPHONES_MODEL
          : undefined;
        const model = modelInput === undefined ? undefined : toBlenderModelSpec(modelInput);
        const result = await runBlenderHeadless({
          ...(model === undefined ? {} : { pythonScript: createBlenderModelScript(model) }),
          ...(sourceImagePath === undefined ? {} : { sourceImagePath }),
          outputGlbName: configuration.outputGlbName,
          target: configuration.target,
          ...(configuration.maxTriangles === undefined
            ? {}
            : { maxTriangles: configuration.maxTriangles })
        });
        return structuredToolResult({
          ...result,
          modelName: model?.name ?? basename(sourceImagePath ?? "image-to-3d")
        });
      }
      case "probe_video": {
        const configuration = probeVideoSchema.parse(request.params.arguments ?? {});
        const result = await probeVideo(configuration.filePath);
        return structuredToolResult({ ...result });
      }
      case "extract_video_frames": {
        const configuration = extractVideoFramesSchema.parse(request.params.arguments ?? {});
        const frames = await extractVideoFrames({
          filePath: configuration.filePath,
          ...(configuration.startSeconds === undefined ? {} : { startSeconds: configuration.startSeconds }),
          ...(configuration.endSeconds === undefined ? {} : { endSeconds: configuration.endSeconds }),
          ...(configuration.maxFrames === undefined ? {} : { maxFrames: configuration.maxFrames }),
          ...(configuration.width === undefined ? {} : { width: configuration.width })
        });
        return {
          content: frames.flatMap((frame) => [
            { type: "text" as const, text: `Frame at ${frame.timestampSeconds.toFixed(1)}s` },
            { type: "image" as const, data: frame.dataBase64, mimeType: frame.mimeType }
          ])
        };
      }
      case "optimize_glb_asset": {
        const configuration = optimizeGlbAssetSchema.parse(request.params.arguments ?? {});
        const inputPath = await resolveWorkspaceFilePath(configuration.filePath, "GLB");
        if (extname(inputPath).toLowerCase() !== ".glb") {
          throw new TypeError("Input file must have a .glb extension.");
        }

        const outputPathRequest = configuration.outputPath
          ?? join(
            dirname(inputPath),
            `${basename(inputPath, extname(inputPath))}.optimized.glb`
          );
        const outputPath = await resolveWorkspaceOutputPath(outputPathRequest, "GLB");
        if (normalizeFilePath(inputPath) === normalizeFilePath(outputPath)) {
          throw new TypeError("outputPath must not overwrite the input GLB.");
        }
        if (extname(outputPath).toLowerCase() !== ".glb") {
          throw new TypeError("outputPath must have a .glb extension.");
        }

        const input = new Uint8Array(await readFile(inputPath));
        const before = await auditGlbBuffer(input);
        const optimized = await optimizeGlbBuffer(input, configuration.target);
        const after = await auditGlbBuffer(optimized);
        await writeFile(outputPath, optimized, { flag: "wx" });
        const bytesSaved = input.byteLength - optimized.byteLength;
        return structuredToolResult({
          target: configuration.target,
          input: { filePath: inputPath, bytes: input.byteLength, ...before },
          output: { filePath: outputPath, bytes: optimized.byteLength, ...after },
          bytesSaved,
          reductionPercent: Number(((bytesSaved / input.byteLength) * 100).toFixed(2))
        });
      }
      default:
        return {
          content: [{ type: "text", text: `Unknown tool: ${request.params.name}` }],
          isError: true
        };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { content: [{ type: "text", text: message }], isError: true };
  }
});

function normalizeFilePath(filePath: string): string {
  const normalizedPath = resolve(filePath);
  return process.platform === "win32" ? normalizedPath.toLowerCase() : normalizedPath;
}

function structuredToolResult(value: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    structuredContent: value
  };
}

function mergeRecipeOverrides(
  defaults: object,
  parsedOverrides: object,
  rawInput: unknown
): object {
  const merged = { ...defaults };
  if (typeof rawInput !== "object" || rawInput === null) return merged;

  for (const key of Object.keys(parsedOverrides)) {
    if (Object.hasOwn(rawInput, key)) {
      Object.assign(merged, { [key]: Reflect.get(parsedOverrides, key) });
    }
  }
  return merged;
}

function resolveProductShowcaseRecipe(
  recipeId: string,
  parsedOptions: ProductShowcaseOptionsInput,
  rawInput: unknown
): ProductShowcaseOptionsInput {
  const recipe = getRecipeById(recipeId);
  if (!recipe) throw new RangeError(`Unknown visual recipe: ${recipeId}`);
  if (recipe.id !== "studio-hardware-showcase") {
    throw new TypeError(`Recipe ${recipeId} cannot generate a product showcase.`);
  }
  if (!recipe.compatibleTargets.includes(parsedOptions.target)) {
    throw new TypeError(`Recipe ${recipeId} is not compatible with target ${parsedOptions.target}.`);
  }

  const resolved = productShowcaseSchema.parse(
    mergeRecipeOverrides(
      recipe.configurations[parsedOptions.target].arguments,
      parsedOptions,
      rawInput
    )
  );
  const { recipeId: _recipeId, ...options } = resolved;
  return options;
}

function resolveScrollCameraRecipe(
  recipeId: string,
  parsedOptions: ScrollCameraOptionsInput,
  rawInput: unknown
): ScrollCameraOptionsInput {
  const recipe = getRecipeById(recipeId);
  if (!recipe) throw new RangeError(`Unknown visual recipe: ${recipeId}`);
  if (recipe.id !== "earth-odyssey-scrollytelling") {
    throw new TypeError(`Recipe ${recipeId} cannot generate a scroll camera scene.`);
  }
  if (!recipe.compatibleTargets.includes(parsedOptions.target)) {
    throw new TypeError(`Recipe ${recipeId} is not compatible with target ${parsedOptions.target}.`);
  }

  const resolved = scrollCameraSchema.parse(
    mergeRecipeOverrides(
      recipe.configurations[parsedOptions.target].arguments,
      parsedOptions,
      rawInput
    )
  );
  const { recipeId: _recipeId, ...options } = resolved;
  return options;
}

function createShowcaseSnippet(configuration: ProductShowcaseOptionsInput): { html: string; typescript: string } {
  const options = JSON.stringify(configuration, null, 2);
  return {
    html: `<main id="showcase-viewport" style="position:relative;width:100%;height:100vh;overflow:hidden;touch-action:none;cursor:grab"><canvas id="showcase-canvas" style="position:absolute;inset:0;width:100%;height:100%"></canvas><div id="showcase-hotspots" style="position:absolute;inset:0;pointer-events:none"></div></main>`,
    typescript: `import { FogExp2, WebGLRenderer } from "three";
import { getRecommendedPixelRatio } from "herramienta-pro-generar-recursos/core";
import { createProductShowcase, mountHotspotCards } from "herramienta-pro-generar-recursos/3d-asset-studio";
import type { ProductShowcaseOptions } from "herramienta-pro-generar-recursos/3d-asset-studio";
import { createGodRaysRig, createVolumetricFogLayer } from "herramienta-pro-generar-recursos/atmosphere-shaders";

const configuration = ${options} satisfies ProductShowcaseOptions;
const viewport = document.querySelector<HTMLElement>("#showcase-viewport")!;
const canvas = document.querySelector<HTMLCanvasElement>("#showcase-canvas")!;
const hotspotContainer = document.querySelector<HTMLElement>("#showcase-hotspots")!;
const { enableGodRays, enableVolumetricFog, ...showcaseOptions } = configuration;
const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(getRecommendedPixelRatio(configuration.target));
const showcase = createProductShowcase({
  ...showcaseOptions,
  renderer,
  enableGodRays: false,
  enableVolumetricFog: false
});
const godRays = enableGodRays ? createGodRaysRig({ target: configuration.target }) : null;
const fogLayer = enableVolumetricFog ? createVolumetricFogLayer({ target: configuration.target }) : null;
if (godRays) showcase.scene.add(godRays.group);
if (fogLayer) showcase.scene.add(fogLayer.group);
const hotspots = mountHotspotCards(showcase, hotspotContainer);
let previousTime = 0;
let elapsedSeconds = 0;
let frame = 0;
let activePointerId = -1;
let dragStartX = 0;
let dragStartProgress = 0;

function handlePointerDown(event: PointerEvent): void {
  activePointerId = event.pointerId;
  dragStartX = event.clientX;
  dragStartProgress = showcase.getRotationProgress();
  viewport.setPointerCapture(event.pointerId);
}

function handlePointerMove(event: PointerEvent): void {
  if (event.pointerId !== activePointerId || viewport.clientWidth === 0) return;
  showcase.setScrollRotation(
    dragStartProgress + (event.clientX - dragStartX) / viewport.clientWidth
  );
}

function handlePointerEnd(event: PointerEvent): void {
  if (event.pointerId === activePointerId) activePointerId = -1;
}

function resize(): void {
  const bounds = viewport.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  renderer.setSize(bounds.width, bounds.height, false);
  showcase.camera.aspect = bounds.width / bounds.height;
  showcase.camera.updateProjectionMatrix();
}

function render(time: number): void {
  const dt = previousTime === 0 ? 0 : Math.min((time - previousTime) / 1000, 0.1);
  previousTime = time;
  elapsedSeconds += dt;
  showcase.update(dt);
  godRays?.update(elapsedSeconds, showcase.camera);
  fogLayer?.update(showcase.getRotationProgress(), elapsedSeconds);
  if (fogLayer && showcase.scene.fog instanceof FogExp2) {
    fogLayer.setAtmosphere(showcase.scene.fog.color, showcase.scene.fog.density);
  }
  hotspots.update();
  renderer.render(showcase.scene, showcase.camera);
  frame = requestAnimationFrame(render);
}

resize();
window.addEventListener("resize", resize);
viewport.addEventListener("pointerdown", handlePointerDown);
viewport.addEventListener("pointermove", handlePointerMove);
viewport.addEventListener("pointerup", handlePointerEnd);
viewport.addEventListener("pointercancel", handlePointerEnd);
frame = requestAnimationFrame(render);

export function dispose(): void {
  cancelAnimationFrame(frame);
  window.removeEventListener("resize", resize);
  viewport.removeEventListener("pointerdown", handlePointerDown);
  viewport.removeEventListener("pointermove", handlePointerMove);
  viewport.removeEventListener("pointerup", handlePointerEnd);
  viewport.removeEventListener("pointercancel", handlePointerEnd);
  hotspots.dispose();
  godRays?.dispose();
  fogLayer?.dispose();
  showcase.dispose();
  renderer.dispose();
}`
  };
}

function createScrollSnippet(configuration: ScrollCameraOptionsInput): { html: string; typescript: string } {
  const options = JSON.stringify(configuration, null, 2);
  return {
    html: `<main id="scroll-scene" style="position:relative;height:100vh;overflow-y:auto"><canvas id="scroll-canvas" style="position:fixed;inset:0;width:100%;height:100vh;pointer-events:none"></canvas><div id="globe-pins" style="position:fixed;inset:0;pointer-events:none"></div><div id="scroll-content" style="position:relative;z-index:1;min-height:520vh;display:grid;align-content:space-around;padding:8vh 8vw"><section><h1>Above the ridge</h1><p>Begin in the dark, where the first light meets the mountain.</p></section><section><h2>Across the sea</h2><p>Follow a cargo ship beneath the rising camera.</p></section><section><h2>Through the clouds</h2><p>Rise into a softer, brighter atmosphere.</p></section><section><h2>One living planet</h2><p>Discover the Earth and its geographic stories.</p></section><section><h2>Back to the forest</h2><p>Return to the canopy, carried by the last sunbeams.</p></section></div></main>`,
    typescript: `import { FogExp2, WebGLRenderer } from "three";
import { getRecommendedPixelRatio } from "herramienta-pro-generar-recursos/core";
import { bindLenisScroll, createScrollCameraRig, mountGlobePins } from "herramienta-pro-generar-recursos/scroll-camera-rig";
import type { ScrollCameraRigOptions } from "herramienta-pro-generar-recursos/scroll-camera-rig";
import { createGodRaysRig, createVolumetricFogLayer } from "herramienta-pro-generar-recursos/atmosphere-shaders";

const configuration = ${options} satisfies ScrollCameraRigOptions;
const viewport = document.querySelector<HTMLElement>("#scroll-scene")!;
const canvas = document.querySelector<HTMLCanvasElement>("#scroll-canvas")!;
const scrollContent = document.querySelector<HTMLElement>("#scroll-content")!;
const pinContainer = document.querySelector<HTMLElement>("#globe-pins")!;
const { enableGodRays, enableVolumetricFog, ...rigOptions } = configuration;
const rig = createScrollCameraRig({
  ...rigOptions,
  enableGodRays: false,
  enableVolumetricFog: false
});
const scrollBinding = bindLenisScroll(rig, {
  wrapper: viewport,
  content: scrollContent,
  smoothWheel: true
});
const godRays = enableGodRays ? createGodRaysRig({ target: configuration.target }) : null;
const fogLayer = enableVolumetricFog ? createVolumetricFogLayer({ target: configuration.target }) : null;
if (godRays) rig.scene.add(godRays.group);
if (fogLayer) rig.scene.add(fogLayer.group);
const pinOverlay = rig.globe ? mountGlobePins(rig, pinContainer) : null;
const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(getRecommendedPixelRatio(configuration.target));
let previousTime = 0;
let elapsedSeconds = 0;
let frame = 0;

function render(time: number): void {
  const dt = previousTime === 0 ? 0 : Math.min((time - previousTime) / 1000, 0.1);
  previousTime = time;
  elapsedSeconds += dt;
  scrollBinding.update(time);
  const progress = scrollBinding.lenis.progress;
  if (godRays) godRays.group.visible = progress >= 0.74;
  godRays?.update(elapsedSeconds, rig.camera);
  fogLayer?.update(progress, elapsedSeconds);
  if (fogLayer && rig.scene.fog instanceof FogExp2) {
    fogLayer.setAtmosphere(rig.scene.fog.color, rig.scene.fog.density);
  }
  pinOverlay?.update();
  renderer.render(rig.scene, rig.camera);
  frame = requestAnimationFrame(render);
}

function resize(): void {
  const bounds = viewport.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  renderer.setSize(bounds.width, bounds.height, false);
  rig.camera.aspect = bounds.width / bounds.height;
  rig.camera.updateProjectionMatrix();
}

resize();
window.addEventListener("resize", resize);
frame = requestAnimationFrame(render);

export function dispose(): void {
  cancelAnimationFrame(frame);
  window.removeEventListener("resize", resize);
  scrollBinding.dispose();
  pinOverlay?.dispose();
  godRays?.dispose();
  fogLayer?.dispose();
  rig.dispose();
  renderer.dispose();
}`
  };
}

const transport = new StdioServerTransport();
await server.connect(transport);
