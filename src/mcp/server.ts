import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema
} from "@modelcontextprotocol/sdk/types.js";
import { createProductShowcase } from "../modules/3d-asset-studio/index.js";
import { generateLiquidLoader } from "../modules/liquid-loaders-ui/index.js";
import { createScrollCameraRig } from "../modules/scroll-camera-rig/index.js";

const server = new Server(
  { name: "herramienta-pro-generar-recursos", version: "0.1.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "generate_liquid_loader",
      description: "Genera una plantilla HTML autocontenida de loader líquido para web o WebView móvil.",
      inputSchema: {
        type: "object",
        properties: {
          target: { type: "string", enum: ["web", "mobile"], description: "Destino de renderizado." },
          color: { type: "string", pattern: "^#(?:[\\da-fA-F]{3}|[\\da-fA-F]{4}|[\\da-fA-F]{6}|[\\da-fA-F]{8})$", description: "Color hexadecimal del líquido." },
          backgroundColor: { type: "string", pattern: "^#(?:[\\da-fA-F]{3}|[\\da-fA-F]{4}|[\\da-fA-F]{6}|[\\da-fA-F]{8})$", description: "Color hexadecimal del fondo." },
          waveSpeed: { type: "number", minimum: 0.1, maximum: 5, description: "Velocidad de onda entre 0.1 y 5." },
          waveHeight: { type: "number", minimum: 4, maximum: 45, description: "Altura visual de onda en píxeles." },
          logoText: { type: "string", description: "Texto central del logotipo." },
          durationSeconds: { type: "number", minimum: 0.4, maximum: 10, description: "Duración base de animación en segundos." }
        }
      }
    },
    {
      name: "generate_3d_product_showcase",
      description: "Valida y describe una escena de producto 3D con luces de contorno y hotspots.",
      inputSchema: {
        type: "object",
        properties: {
          target: { type: "string", enum: ["web", "mobile"] },
          productColor: { type: "string", pattern: "^#(?:[\\da-fA-F]{3}|[\\da-fA-F]{4}|[\\da-fA-F]{6}|[\\da-fA-F]{8})$", description: "Color hexadecimal del producto." },
          rimLightColor: { type: "string", pattern: "^#(?:[\\da-fA-F]{3}|[\\da-fA-F]{4}|[\\da-fA-F]{6}|[\\da-fA-F]{8})$", description: "Color hexadecimal de la luz lateral." },
          lightIntensity: { type: "number", minimum: 0, maximum: 10, description: "Intensidad entre 0 y 10." },
          addReflectiveFloor: { type: "boolean" },
          addAmbientFog: { type: "boolean" }
        }
      }
    },
    {
      name: "generate_scroll_camera_scene",
      description: "Crea la configuración de una cámara 3D controlable mediante progreso de scroll.",
      inputSchema: {
        type: "object",
        properties: {
          target: { type: "string", enum: ["web", "mobile"] },
          preset: { type: "string", enum: ["product-detail", "clouds-to-orbit"] },
          fov: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 180, description: "Campo de visión de la cámara en grados." }
        }
      }
    }
  ]
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const args = request.params.arguments ?? {};
  try {
    switch (request.params.name) {
      case "generate_liquid_loader": {
        const result = generateLiquidLoader({
          target: readEnum(args.target, ["web", "mobile"], "web"),
          color: readString(args.color, "#27c2c7"),
          backgroundColor: readString(args.backgroundColor, "#101827"),
          waveSpeed: readNumber(args.waveSpeed, 1),
          waveHeight: readNumber(args.waveHeight, 18),
          logoText: readString(args.logoText, "Marca"),
          durationSeconds: readNumber(args.durationSeconds, 1.8)
        });
        return { content: [{ type: "text", text: result.markup }] };
      }
      case "generate_3d_product_showcase": {
        const showcase = createProductShowcase({
          target: readEnum(args.target, ["web", "mobile"], "web"),
          productColor: readString(args.productColor, "#d9e2f2"),
          rimLightColor: readString(args.rimLightColor, "#38bdf8"),
          lightIntensity: readNumber(args.lightIntensity, 2),
          addReflectiveFloor: readBoolean(args.addReflectiveFloor, true),
          addAmbientFog: readBoolean(args.addAmbientFog, true)
        });
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              target: showcase.target,
              camera: { fov: showcase.camera.fov, position: showcase.camera.position.toArray() },
              product: "physical-material product mockup",
              hotspots: showcase.hotspots,
              glbExport: "Use exportShowcaseGlb(showcase) in a browser runtime."
            }, null, 2)
          }]
        };
      }
      case "generate_scroll_camera_scene": {
        const rig = createScrollCameraRig({
          target: readEnum(args.target, ["web", "mobile"], "web"),
          preset: readEnum(args.preset, ["product-detail", "clouds-to-orbit"], "product-detail"),
          fov: readNumber(args.fov, 38)
        });
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              target: rig.target,
              preset: rig.preset,
              fov: rig.camera.fov,
              startPosition: rig.camera.position.toArray(),
              supportedProgressRange: [0, 1]
            }, null, 2)
          }]
        };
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

function readString(value: unknown, fallback: string): string {
  if (value === undefined) return fallback;
  if (typeof value !== "string") throw new TypeError("Expected a string argument.");
  return value;
}

function readNumber(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError("Expected a finite number argument.");
  return value;
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new TypeError("Expected a boolean argument.");
  return value;
}

function readEnum<const Values extends readonly string[]>(
  value: unknown,
  values: Values,
  fallback: Values[number]
): Values[number] {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !values.includes(value)) {
    throw new TypeError(`Expected one of: ${values.join(", ")}.`);
  }
  return value;
}

const transport = new StdioServerTransport();
await server.connect(transport);
