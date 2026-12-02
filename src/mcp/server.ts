import { z } from "zod";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema
} from "@modelcontextprotocol/sdk/types.js";
import { createProductShowcase } from "../modules/3d-asset-studio/index.js";
import { generateLiquidLoader } from "../modules/liquid-loaders-ui/index.js";
import { createScrollCameraRig } from "../modules/scroll-camera-rig/index.js";

const hexColorSchema = z.string().regex(
  /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i,
  "Expected a hexadecimal color."
);
const targetSchema = z.enum(["web", "mobile"]).default("web");
const studioThemeSchema = z.enum(["dark-crimson", "dark-cyan", "light-studio"]);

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
  theme: studioThemeSchema.optional()
}).strict();

const productShowcaseSchema = z.object({
  target: targetSchema,
  theme: studioThemeSchema.optional(),
  products: z.array(showcaseProductSchema).min(1).max(12).optional(),
  productColor: hexColorSchema.default("#d9e2f2"),
  rimLightColor: hexColorSchema.default("#38bdf8"),
  lightIntensity: z.number().min(0).max(10).default(2),
  addReflectiveFloor: z.boolean().default(true),
  addAmbientFog: z.boolean().default(true),
  fogColor: hexColorSchema.default("#111827"),
  fogDensity: z.number().min(0).max(0.2).default(0.035),
  hotspots: z.array(hotspotSchema).max(30).optional()
}).strict();

const vectorSchema = z.tuple([z.number(), z.number(), z.number()]);
const globePinSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().min(1).max(120),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180)
}).strict();

const scrollCameraSchema = z.object({
  target: targetSchema,
  preset: z.enum(["product-detail", "clouds-to-orbit"]).default("product-detail"),
  startPosition: vectorSchema.optional(),
  endPosition: vectorSchema.optional(),
  startLookAt: vectorSchema.optional(),
  endLookAt: vectorSchema.optional(),
  fov: z.number().gt(0).lt(180).default(38),
  damping: z.number().min(0).max(100).default(8),
  fogDensity: z.number().min(0).max(0.2).default(0.008),
  globePins: z.array(globePinSchema).max(100).optional()
}).strict();

type LiquidLoaderInput = z.infer<typeof liquidLoaderSchema>;
type ProductShowcaseInput = z.infer<typeof productShowcaseSchema>;
type ScrollCameraInput = z.infer<typeof scrollCameraSchema>;

const server = new Server(
  { name: "herramienta-pro-generar-recursos", version: "0.1.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "generate_liquid_loader",
      description: "Genera una transición líquida autocontenida para navegador o WebView móvil.",
      inputSchema: z.toJSONSchema(liquidLoaderSchema, { io: "input" })
    },
    {
      name: "generate_3d_product_showcase",
      description: "Genera una configuración de estudio 3D con hotspots y snippets listos para Web/WebView.",
      inputSchema: z.toJSONSchema(productShowcaseSchema, { io: "input" })
    },
    {
      name: "generate_scroll_camera_scene",
      description: "Genera una escena de cámara con presets, pines de globo y ciclo de render listo para integrar.",
      inputSchema: z.toJSONSchema(scrollCameraSchema, { io: "input" })
    }
  ]
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    switch (request.params.name) {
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
        const configuration = productShowcaseSchema.parse(request.params.arguments ?? {});
        const products = configuration.products?.map((item) => ({
          id: item.id,
          name: item.name,
          color: item.color,
          rimColor: item.rimColor,
          ...(item.theme === undefined ? {} : { theme: item.theme })
        }));
        const hotspots = configuration.hotspots?.map((item) => ({
          id: item.id,
          label: item.label,
          position: item.position,
          ...(item.visibleRange === undefined ? {} : { visibleRange: item.visibleRange })
        }));
        const showcase = createProductShowcase({
          target: configuration.target,
          ...(configuration.theme === undefined ? {} : { theme: configuration.theme }),
          ...(products === undefined ? {} : { products }),
          productColor: configuration.productColor,
          rimLightColor: configuration.rimLightColor,
          lightIntensity: configuration.lightIntensity,
          addReflectiveFloor: configuration.addReflectiveFloor,
          addAmbientFog: configuration.addAmbientFog,
          fogColor: configuration.fogColor,
          fogDensity: configuration.fogDensity,
          ...(hotspots === undefined ? {} : { hotspots })
        });
        try {
          return structuredToolResult({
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
        const configuration = scrollCameraSchema.parse(request.params.arguments ?? {});
        const rig = createScrollCameraRig({
          target: configuration.target,
          preset: configuration.preset,
          fov: configuration.fov,
          damping: configuration.damping,
          fogDensity: configuration.fogDensity,
          ...(configuration.startPosition === undefined ? {} : { startPosition: configuration.startPosition }),
          ...(configuration.endPosition === undefined ? {} : { endPosition: configuration.endPosition }),
          ...(configuration.startLookAt === undefined ? {} : { startLookAt: configuration.startLookAt }),
          ...(configuration.endLookAt === undefined ? {} : { endLookAt: configuration.endLookAt }),
          ...(configuration.globePins === undefined ? {} : { globePins: configuration.globePins })
        });
        try {
          return structuredToolResult({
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

function structuredToolResult(value: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    structuredContent: value
  };
}

function createShowcaseSnippet(configuration: ProductShowcaseInput): { html: string; typescript: string } {
  const options = JSON.stringify(configuration, null, 2);
  return {
    html: `<main id="showcase-viewport" style="position:relative;width:100%;height:100vh;overflow:hidden"><canvas id="showcase-canvas" style="position:absolute;inset:0;width:100%;height:100%"></canvas><div id="showcase-hotspots" style="position:absolute;inset:0;pointer-events:none"></div></main>`,
    typescript: `import { WebGLRenderer, Mesh, MeshStandardMaterial } from "three";
import { getRecommendedPixelRatio } from "herramienta-pro-generar-recursos/core";
import { createProductShowcase, mountHotspotCards } from "herramienta-pro-generar-recursos/3d-asset-studio";

const configuration = ${options} as const;
const viewport = document.querySelector<HTMLElement>("#showcase-viewport")!;
const canvas = document.querySelector<HTMLCanvasElement>("#showcase-canvas")!;
const hotspotContainer = document.querySelector<HTMLElement>("#showcase-hotspots")!;
const showcase = createProductShowcase(configuration);
const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(getRecommendedPixelRatio(configuration.target));
const hotspots = mountHotspotCards(showcase, hotspotContainer);
let previousTime = 0;
let frame = 0;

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
  showcase.update(dt);
  hotspots.update();
  renderer.render(showcase.scene, showcase.camera);
  frame = requestAnimationFrame(render);
}

resize();
window.addEventListener("resize", resize);
frame = requestAnimationFrame(render);

export function dispose(): void {
  cancelAnimationFrame(frame);
  window.removeEventListener("resize", resize);
  hotspots.dispose();
  showcase.dispose();
  renderer.dispose();
}`
  };
}

function createScrollSnippet(configuration: ScrollCameraInput): { html: string; typescript: string } {
  const options = JSON.stringify(configuration, null, 2);
  return {
    html: `<main id="scroll-scene" style="position:relative;height:100vh;overflow-y:auto"><canvas id="scroll-canvas" style="position:fixed;inset:0;width:100%;height:100vh;pointer-events:none"></canvas><div id="globe-pins" style="position:fixed;inset:0;pointer-events:none"></div><div id="scroll-content" style="position:relative;z-index:1;min-height:220vh;display:grid;align-content:space-around;padding:8vh 8vw"><h1>Terrain to orbit</h1><p>Scroll to travel through the atmosphere.</p><h2>Orbital view</h2></div></main>`,
    typescript: `import { WebGLRenderer } from "three";
import { getRecommendedPixelRatio } from "herramienta-pro-generar-recursos/core";
import { createScrollCameraRig, mountGlobePins } from "herramienta-pro-generar-recursos/scroll-camera-rig";

const configuration = ${options} as const;
const viewport = document.querySelector<HTMLElement>("#scroll-scene")!;
const canvas = document.querySelector<HTMLCanvasElement>("#scroll-canvas")!;
const scrollContent = document.querySelector<HTMLElement>("#scroll-content")!;
const pinContainer = document.querySelector<HTMLElement>("#globe-pins")!;
const rig = createScrollCameraRig(configuration);
const pinOverlay = rig.globe ? mountGlobePins(rig, pinContainer) : null;
const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(getRecommendedPixelRatio(configuration.target));
let previousTime = 0;
let frame = 0;

function render(time: number): void {
  const dt = previousTime === 0 ? 0 : Math.min((time - previousTime) / 1000, 0.1);
  previousTime = time;
  const travel = scrollContent.scrollHeight - viewport.clientHeight;
  const progress = travel > 0 ? viewport.scrollTop / travel : 0;
  rig.update(progress, dt);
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
  pinOverlay?.dispose();
  rig.dispose();
  renderer.dispose();
}`
  };
}

const transport = new StdioServerTransport();
await server.connect(transport);
