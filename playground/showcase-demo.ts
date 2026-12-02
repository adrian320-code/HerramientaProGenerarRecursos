import {
  WebGLRenderer
} from "three";
import { getRecommendedPixelRatio } from "../src/core/runtime.js";
import {
  createProductShowcase,
  mountHotspotCards
} from "../src/modules/3d-asset-studio/index.js";
import type {
  HotspotConfig,
  ProductShowcaseOptions
} from "../src/modules/3d-asset-studio/index.js";
import { generateLiquidLoader } from "../src/modules/liquid-loaders-ui/index.js";
import {
  bindScrollProgress,
  createScrollCameraRig,
  mountGlobePins
} from "../src/modules/scroll-camera-rig/index.js";
import type { GlobePinConfig } from "../src/modules/scroll-camera-rig/index.js";

function requiredElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Demo element not found: ${selector}`);
  return element;
}

const productStage = requiredElement<HTMLElement>("[data-product-stage]");
const productCanvas = requiredElement<HTMLCanvasElement>("[data-product-canvas]");
const hotspotLayer = requiredElement<HTMLElement>("[data-hotspot-layer]");
const cameraStage = requiredElement<HTMLElement>("[data-camera-stage]");
const cameraCanvas = requiredElement<HTMLCanvasElement>("[data-camera-canvas]");
const cameraStory = requiredElement<HTMLElement>("[data-camera-story]");
const pinLayer = requiredElement<HTMLElement>("[data-pin-layer]");
const cameraProgress = requiredElement<HTMLElement>("[data-camera-progress]");
const cameraPercent = requiredElement<HTMLElement>("[data-camera-percent]");
const pinFeedback = requiredElement<HTMLElement>("[data-pin-feedback]");
const productName = requiredElement<HTMLElement>("[data-product-name]");
const productDescription = requiredElement<HTMLElement>("[data-product-description]");
const productTheme = requiredElement<HTMLElement>("[data-product-theme]");
const fpsLabel = requiredElement<HTMLElement>("[data-demo-fps]");
const drawCallsLabel = requiredElement<HTMLElement>("[data-demo-calls]");
const liquidCover = requiredElement<HTMLIFrameElement>("[data-liquid-cover]");
const productButtons = Array.from(
  document.querySelectorAll<HTMLButtonElement>("[data-product]")
);

const products: NonNullable<ProductShowcaseOptions["products"]> = [
  {
    id: "nova",
    name: "Nova",
    color: "#c98670",
    rimColor: "#ff456b",
    theme: "dark-crimson"
  },
  {
    id: "cylinder",
    name: "Cylindro",
    color: "#50bdcf",
    rimColor: "#38d9ef",
    theme: "dark-cyan"
  },
  {
    id: "halo",
    name: "Halo",
    color: "#ddd6c9",
    rimColor: "#d97735",
    theme: "light-studio"
  }
];

const productDescriptions: Record<string, string> = {
  nova: "Carcasa facetada, acabado cerámico y una luz carmesí de estudio que realza sus bordes.",
  cylinder: "Un cuerpo torneado de líneas limpias, con reflejos cian y una silueta compacta.",
  halo: "Una pieza esférica de acabado claro, rodeada por un aro metálico en un estudio luminoso."
};

const hotspots: HotspotConfig[] = [
  {
    id: "shell",
    label: "Acabado cerámico",
    position: [0.62, 0.52, 0.35],
    visibleRange: [0, 0.28]
  },
  {
    id: "silhouette",
    label: "Silueta compacta",
    position: [-0.62, 0.1, 0.42],
    visibleRange: [0.3, 0.62]
  },
  {
    id: "signature",
    label: "Detalle de firma",
    position: [0.1, -0.55, -0.34],
    visibleRange: [0.68, 1]
  }
];

const showcase = createProductShowcase({
  target: "web",
  products,
  hotspots
});
const showcaseRenderer = new WebGLRenderer({
  canvas: productCanvas,
  antialias: true,
  alpha: false
});
showcaseRenderer.setPixelRatio(getRecommendedPixelRatio("web"));
const hotspotOverlay = mountHotspotCards(showcase, hotspotLayer);

const pins: GlobePinConfig[] = [
  { id: "new-york", label: "New York", lat: 40.7, lon: -74 },
  { id: "london", label: "London", lat: 51.5, lon: -0.1 },
  { id: "tokyo", label: "Tokyo", lat: 35.7, lon: 139.7 },
  { id: "sydney", label: "Sydney", lat: -33.9, lon: 151.2 }
];
const rig = createScrollCameraRig({
  target: "web",
  preset: "clouds-to-orbit",
  globePins: pins
});
const cameraRenderer = new WebGLRenderer({
  canvas: cameraCanvas,
  antialias: true,
  alpha: false
});
cameraRenderer.setPixelRatio(getRecommendedPixelRatio("web"));
const pinOverlay = mountGlobePins(rig, pinLayer, (pin) => {
  pinFeedback.textContent = `${pin.label} · ${pin.lat.toFixed(1)}°, ${pin.lon.toFixed(1)}°`;
});
const unbindCameraScroll = bindScrollProgress(rig, cameraStory, (progress) => {
  cameraProgress.style.transform = `scaleX(${progress})`;
  cameraPercent.textContent = `${String(Math.round(progress * 100)).padStart(2, "0")}%`;
});

const resizeProduct = (): void => {
  const bounds = productStage.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  showcaseRenderer.setSize(bounds.width, bounds.height, false);
  showcase.camera.aspect = bounds.width / bounds.height;
  showcase.camera.updateProjectionMatrix();
};
const resizeCamera = (): void => {
  const bounds = cameraStage.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  cameraRenderer.setSize(bounds.width, bounds.height, false);
  rig.camera.aspect = bounds.width / bounds.height;
  rig.camera.updateProjectionMatrix();
};
const productResizeObserver = new ResizeObserver(resizeProduct);
const cameraResizeObserver = new ResizeObserver(resizeCamera);
productResizeObserver.observe(productStage);
cameraResizeObserver.observe(cameraStage);
resizeProduct();
resizeCamera();

let selectedProductId = products[0]!.id;
let glitchTimer = 0;
const selectProduct = (id: string): void => {
  const config = products.find((item) => item.id === id);
  if (!config) throw new RangeError(`Unknown product: ${id}`);
  if (selectedProductId !== id) {
    showcase.selectProduct(id);
    selectedProductId = id;
    productStage.classList.remove("is-switching");
    void productStage.offsetWidth;
    productStage.classList.add("is-switching");
    window.clearTimeout(glitchTimer);
    glitchTimer = window.setTimeout(() => {
      productStage.classList.remove("is-switching");
    }, 460);
  }

  productName.textContent = config.name;
  productDescription.textContent = productDescriptions[id] ?? "";
  productTheme.textContent = (config.theme ?? "dark-cyan").replace("-", " ").toUpperCase();
  for (const button of productButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.product === id));
  }
};

const handleProductSelection = (event: Event): void => {
  const button = event.currentTarget;
  if (!(button instanceof HTMLButtonElement) || !button.dataset.product) return;
  selectProduct(button.dataset.product);
};
for (const button of productButtons) {
  button.addEventListener("click", handleProductSelection);
}
selectProduct(selectedProductId);

const syncRotationToPageScroll = (): void => {
  const scrollDistance = document.documentElement.scrollHeight - window.innerHeight;
  showcase.setScrollRotation(
    scrollDistance > 0 ? window.scrollY / scrollDistance : 0
  );
};
window.addEventListener("scroll", syncRotationToPageScroll, { passive: true });
syncRotationToPageScroll();

const handleLiquidMessage = (event: MessageEvent<unknown>): void => {
  if (event.source !== liquidCover.contentWindow) return;
  if (typeof event.data !== "object" || event.data === null) return;
  const message = event.data as { type?: unknown; phase?: unknown };
  if (message.type !== "liquid-loader") return;
  if (message.phase === "covered") document.body.classList.add("is-covered");
  if (message.phase === "complete") {
    liquidCover.classList.add("is-dismissed");
    window.setTimeout(() => liquidCover.remove(), 450);
  }
};
window.addEventListener("message", handleLiquidMessage);
liquidCover.srcdoc = generateLiquidLoader({
  target: "web",
  mode: "transition",
  origin: "icon-seed",
  color: "#e64467",
  secondaryColor: "#a32957",
  backgroundColor: "#0b1120",
  logoText: "VISUAL",
  targetLogoText: "LAB",
  logoSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="13" fill="none" stroke="#fff" stroke-width="2"/><path d="M16 5v11l8 5" fill="none" stroke="#fff" stroke-width="2"/></svg>',
  autoStart: true
}).markup;

let animationFrame = 0;
let previousTime = 0;
let sampleStartedAt = performance.now();
let sampledFrames = 0;
const renderFrame = (time: number): void => {
  const dt = previousTime === 0 ? 0 : Math.min((time - previousTime) / 1000, 0.1);
  previousTime = time;
  if (!document.hidden) {
    showcase.update(dt);
    showcaseRenderer.render(showcase.scene, showcase.camera);
    hotspotOverlay.update();
    pinOverlay.update();
    cameraRenderer.render(rig.scene, rig.camera);
    sampledFrames += 1;
    if (time - sampleStartedAt >= 500) {
      fpsLabel.textContent = `${Math.round(sampledFrames * 1000 / (time - sampleStartedAt))} FPS`;
      drawCallsLabel.textContent = `${showcaseRenderer.info.render.calls + cameraRenderer.info.render.calls} draw calls`;
      sampledFrames = 0;
      sampleStartedAt = time;
    }
  }
  animationFrame = requestAnimationFrame(renderFrame);
};
animationFrame = requestAnimationFrame(renderFrame);

const cleanup = (): void => {
  cancelAnimationFrame(animationFrame);
  window.clearTimeout(glitchTimer);
  window.removeEventListener("scroll", syncRotationToPageScroll);
  window.removeEventListener("message", handleLiquidMessage);
  for (const button of productButtons) {
    button.removeEventListener("click", handleProductSelection);
  }
  productResizeObserver.disconnect();
  cameraResizeObserver.disconnect();
  unbindCameraScroll();
  hotspotOverlay.dispose();
  pinOverlay.dispose();
  showcase.dispose();
  rig.dispose();
  showcaseRenderer.dispose();
  cameraRenderer.dispose();
  liquidCover.srcdoc = "";
};
window.addEventListener("pagehide", cleanup, { once: true });
