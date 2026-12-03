import "./style.css";
import {
  Mesh,
  MeshStandardMaterial,
  WebGLRenderer
} from "three";
import { getRecommendedPixelRatio } from "../src/core/runtime.js";
import {
  createProductShowcase,
  exportShowcaseGlb,
  mountHotspotCards
} from "../src/modules/3d-asset-studio/index.js";
import {
  bindScrollProgress,
  createScrollCameraRig,
  mountGlobePins
} from "../src/modules/scroll-camera-rig/index.js";
import { generateLiquidLoader } from "../src/modules/liquid-loaders-ui/index.js";

type PlaygroundTab = "studio" | "camera" | "liquid";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Playground root element was not found.");
const integratedDemoPath = app.dataset.integratedDemo ?? "/showcase-demo.html";
const hardwareResourcePath = app.dataset.hardwareResource ?? "/hardware-software-resource.html";

app.innerHTML = `
  <main class="playground">
    <header class="topbar">
      <a class="brand" href="#" aria-label="Herramienta Pro, inicio">
        <span class="brand-mark">H</span>
        <span><strong>RECURSOS</strong><small>VISUAL LAB · 60 FPS</small></span>
      </a>
      <nav class="tabs" aria-label="Módulos del playground" role="tablist">
        <button type="button" class="tab is-active" role="tab" aria-selected="true" data-tab="studio">3D Asset Studio</button>
        <button type="button" class="tab" role="tab" aria-selected="false" data-tab="camera">Scroll Camera Rig</button>
        <button type="button" class="tab" role="tab" aria-selected="false" data-tab="liquid">Liquid Loaders UI</button>
      </nav>
      <a class="button button-demo" href="${integratedDemoPath}">Ver Demo Integrada (3 Efectos)</a>
      <a class="button button-demo" href="${hardwareResourcePath}">Hardware &amp; Software Story</a>
      <span class="online-status"><i></i> LOCAL</span>
    </header>
    <section id="module-panel" class="module-panel" role="tabpanel"></section>
  </main>
`;

const panelElement = app.querySelector<HTMLElement>("#module-panel");
if (!panelElement) throw new Error("Playground module panel was not rendered.");
const panel: HTMLElement = panelElement;
const tabButtons = Array.from(app.querySelectorAll<HTMLButtonElement>("[data-tab]"));

const makeRenderer = (canvas: HTMLCanvasElement): WebGLRenderer => {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(getRecommendedPixelRatio("web"));
  renderer.setClearColor("#0c1421", 1);
  return renderer;
};

function mountStudio(): () => void {
  panel.innerHTML = `
    <div class="module-heading">
      <div><p class="eyebrow">MÓDULO 01 / WEBGL</p><h1>3D Asset Studio</h1><p>Configura un showcase de producto, inspecciona el rendimiento y exporta un GLB.</p></div>
      <button class="button button-primary" type="button" data-download>↓ <span>Descargar .GLB</span></button>
    </div>
    <div class="studio-layout">
      <aside class="control-panel">
        <p class="panel-label">CONFIGURACIÓN</p>
        <label class="control-label">Color del producto<input type="color" value="#d9e2f2" data-product-color></label>
        <label class="control-label">Rim light<input type="color" value="#38bdf8" data-rim-color></label>
        <label class="control-label">Rotación 360°<span class="range-value" data-rotation-value>0°</span><input type="range" min="0" max="100" value="0" data-rotation></label>
        <p class="control-hint">Arrastra el slider para orbitar el producto. Selecciona un hotspot para acercarte a un detalle.</p>
        <p class="panel-label hotspot-heading">HOTSPOTS</p>
        <div class="hotspot-help">Las tarjetas están ancladas al modelo y siguen su rotación.</div>
        <p class="export-status" data-export-status role="status"></p>
      </aside>
      <div class="studio-viewport" data-studio-viewport>
        <canvas data-studio-canvas aria-label="Vista 3D del producto"></canvas>
        <div class="hotspot-layer" data-hotspot-layer></div>
        <div class="performance-badge" aria-live="polite">
          <span class="live-dot"></span><strong data-fps>-- FPS</strong><span class="badge-divider"></span><span data-draw-calls>-- calls</span>
        </div>
        <span class="viewport-caption">DRAG SLIDER TO ROTATE · WEBGL</span>
      </div>
    </div>
  `;

  const viewport = panel.querySelector<HTMLElement>("[data-studio-viewport]");
  const canvas = panel.querySelector<HTMLCanvasElement>("[data-studio-canvas]");
  const hotspotLayer = panel.querySelector<HTMLElement>("[data-hotspot-layer]");
  const productColor = panel.querySelector<HTMLInputElement>("[data-product-color]");
  const rimColor = panel.querySelector<HTMLInputElement>("[data-rim-color]");
  const rotation = panel.querySelector<HTMLInputElement>("[data-rotation]");
  const rotationValue = panel.querySelector<HTMLElement>("[data-rotation-value]");
  const downloadButton = panel.querySelector<HTMLButtonElement>("[data-download]");
  const status = panel.querySelector<HTMLElement>("[data-export-status]");
  const fpsLabel = panel.querySelector<HTMLElement>("[data-fps]");
  const drawCallsLabel = panel.querySelector<HTMLElement>("[data-draw-calls]");
  if (!viewport || !canvas || !hotspotLayer || !productColor || !rimColor || !rotation || !rotationValue || !downloadButton || !status || !fpsLabel || !drawCallsLabel) {
    throw new Error("3D Asset Studio controls were not rendered.");
  }

  const renderer = makeRenderer(canvas);
  const showcase = createProductShowcase({ target: "web", renderer });
  const hotspots = mountHotspotCards(showcase, hotspotLayer);
  let animationFrame = 0;
  let previousTime = 0;
  let sampleStartedAt = performance.now();
  let sampledFrames = 0;

  const resize = (): void => {
    const bounds = viewport.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    renderer.setSize(bounds.width, bounds.height, false);
    showcase.camera.aspect = bounds.width / bounds.height;
    showcase.camera.updateProjectionMatrix();
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(viewport);
  window.addEventListener("resize", resize);
  resize();

  const render = (time: number): void => {
    const dt = previousTime === 0 ? 0 : Math.min((time - previousTime) / 1000, 0.1);
    previousTime = time;
    showcase.update(dt);
    renderer.render(showcase.scene, showcase.camera);
    hotspots.update();
    sampledFrames += 1;
    if (time - sampleStartedAt >= 500) {
      fpsLabel.textContent = `${Math.round(sampledFrames * 1000 / (time - sampleStartedAt))} FPS`;
      drawCallsLabel.textContent = `${renderer.info.render.calls} calls`;
      sampledFrames = 0;
      sampleStartedAt = time;
    }
    animationFrame = requestAnimationFrame(render);
  };
  animationFrame = requestAnimationFrame(render);

  const updateProductColor = (): void => {
    showcase.product.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (material instanceof MeshStandardMaterial) material.color.set(productColor.value);
      }
    });
  };
  const updateRimColor = (): void => showcase.setRimLightColor(rimColor.value);
  const updateRotation = (): void => {
    const value = Number(rotation.value);
    showcase.setScrollRotation(value / 100);
    rotationValue.textContent = `${Math.round(value * 3.6)}°`;
  };
  const downloadGlb = async (): Promise<void> => {
    downloadButton.disabled = true;
    status.textContent = "Generando GLB…";
    try {
      const output = await exportShowcaseGlb(showcase);
      const url = URL.createObjectURL(new Blob([output], { type: "model/gltf-binary" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "product-showcase.glb";
      link.click();
      URL.revokeObjectURL(url);
      status.textContent = "GLB descargado correctamente.";
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      downloadButton.disabled = false;
    }
  };

  productColor.addEventListener("input", updateProductColor);
  rimColor.addEventListener("input", updateRimColor);
  rotation.addEventListener("input", updateRotation);
  downloadButton.addEventListener("click", downloadGlb);
  updateProductColor();
  updateRimColor();
  updateRotation();

  return () => {
    cancelAnimationFrame(animationFrame);
    resizeObserver.disconnect();
    window.removeEventListener("resize", resize);
    productColor.removeEventListener("input", updateProductColor);
    rimColor.removeEventListener("input", updateRimColor);
    rotation.removeEventListener("input", updateRotation);
    downloadButton.removeEventListener("click", downloadGlb);
    hotspots.dispose();
    showcase.dispose();
    renderer.dispose();
  };
}

function mountCameraRig(): () => void {
  panel.innerHTML = `
    <div class="module-heading">
      <div><p class="eyebrow">MÓDULO 02 / CÁMARA COREOGRAFIADA</p><h1>Scroll Camera Rig</h1><p>Recorre una trayectoria cinematográfica con scroll, gestos táctiles y pines geográficos.</p></div>
      <label class="preset-select">PRESET<select data-camera-preset><option value="clouds-to-orbit">Clouds to orbit</option><option value="product-detail">Product detail</option></select></label>
    </div>
    <div class="camera-layout">
      <div class="camera-stage" data-camera-stage>
        <canvas data-camera-canvas aria-label="Escena de cámara 3D"></canvas>
        <div class="globe-pin-layer" data-globe-pin-layer></div>
        <div class="camera-progress"><span data-progress-bar></span></div>
        <div class="camera-stage-label"><span data-progress-label>00%</span><span>SCROLL TO EXPLORE</span></div>
      </div>
      <div class="scroll-container" data-scroll-container>
        <div class="scroll-story">
          <div class="story-block"><span>01 — TERRAIN</span><h2>Sobre la superficie</h2><p>Empieza entre montañas low-poly iluminadas de forma rasante.</p></div>
          <div class="story-block"><span>02 — ATMOSPHERE</span><h2>Atravesando nubes</h2><p>La niebla y las capas de nubes aparecen a mitad del recorrido.</p></div>
          <div class="story-block"><span>03 — ORBIT</span><h2>Vista orbital</h2><p>Los pines del globo solo se muestran en la cara visible.</p></div>
        </div>
      </div>
    </div>
    <p class="scroll-hint">Desplázate dentro del panel — también funciona con gestos táctiles.</p>
  `;

  const stage = panel.querySelector<HTMLElement>("[data-camera-stage]");
  const canvas = panel.querySelector<HTMLCanvasElement>("[data-camera-canvas]");
  const pinLayer = panel.querySelector<HTMLElement>("[data-globe-pin-layer]");
  const scrollContainer = panel.querySelector<HTMLElement>("[data-scroll-container]");
  const presetSelect = panel.querySelector<HTMLSelectElement>("[data-camera-preset]");
  const progressBar = panel.querySelector<HTMLElement>("[data-progress-bar]");
  const progressLabel = panel.querySelector<HTMLElement>("[data-progress-label]");
  if (!stage || !canvas || !pinLayer || !scrollContainer || !presetSelect || !progressBar || !progressLabel) {
    throw new Error("Scroll Camera Rig controls were not rendered.");
  }

  const renderer = makeRenderer(canvas);
  let rig: ReturnType<typeof createScrollCameraRig> | null = null;
  let pinOverlay: ReturnType<typeof mountGlobePins> | null = null;
  let unbindScroll = (): void => undefined;
  let animationFrame = 0;

  const resize = (): void => {
    const bounds = stage.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    renderer.setSize(bounds.width, bounds.height, false);
    if (rig) {
      rig.camera.aspect = bounds.width / bounds.height;
      rig.camera.updateProjectionMatrix();
    }
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  window.addEventListener("resize", resize);

  const setPreset = (): void => {
    unbindScroll();
    pinOverlay?.dispose();
    rig?.dispose();
    scrollContainer.scrollTop = 0;
    const preset = presetSelect.value === "product-detail" ? "product-detail" : "clouds-to-orbit";
    rig = createScrollCameraRig({
      target: "web",
      preset,
      globePins: preset === "clouds-to-orbit"
        ? [
            { id: "new-york", label: "New York", lat: 40.7, lon: -74 },
            { id: "london", label: "London", lat: 51.5, lon: -0.1 },
            { id: "tokyo", label: "Tokyo", lat: 35.7, lon: 139.7 }
          ]
        : []
    });
    pinOverlay = rig.globe ? mountGlobePins(rig, pinLayer) : null;
    unbindScroll = bindScrollProgress(rig, scrollContainer, (progress) => {
      progressBar.style.transform = `scaleX(${progress})`;
      progressLabel.textContent = `${String(Math.round(progress * 100)).padStart(2, "0")}%`;
    });
    resize();
  };
  presetSelect.addEventListener("change", setPreset);
  setPreset();

  const render = (): void => {
    if (rig) {
      pinOverlay?.update();
      renderer.render(rig.scene, rig.camera);
    }
    animationFrame = requestAnimationFrame(render);
  };
  animationFrame = requestAnimationFrame(render);

  return () => {
    cancelAnimationFrame(animationFrame);
    resizeObserver.disconnect();
    window.removeEventListener("resize", resize);
    presetSelect.removeEventListener("change", setPreset);
    unbindScroll();
    pinOverlay?.dispose();
    rig?.dispose();
    renderer.dispose();
  };
}

function mountLiquidLoader(): () => void {
  panel.innerHTML = `
    <div class="module-heading">
      <div><p class="eyebrow">MÓDULO 03 / SVG + CSS</p><h1>Liquid Loaders UI</h1><p>Previsualiza una transición en tres fases con salida portable a WebView.</p></div>
      <button class="button button-primary" type="button" data-play-transition>▶ <span>Disparar transición</span></button>
    </div>
    <div class="liquid-layout">
      <aside class="control-panel liquid-controls">
        <p class="panel-label">ANIMACIÓN</p>
        <label class="control-label">Modo<select data-liquid-mode><option value="transition">Transition</option><option value="loop">Loop</option></select></label>
        <label class="control-label">Origen de onda<select data-liquid-origin><option value="bottom">Desde abajo</option><option value="top">Desde arriba</option><option value="center">Desde el centro</option><option value="icon-seed">Desde el isotipo</option></select></label>
        <label class="control-label">Color principal<input type="color" value="#27c2c7" data-liquid-color></label>
        <label class="control-label">Segunda capa<input type="color" value="#187eaa" data-liquid-secondary></label>
        <label class="control-label">Logotipo<input type="text" value="Marca" maxlength="64" data-liquid-logo></label>
        <p class="panel-label device-label">VISTA PREVIA</p>
        <div class="device-toggle" role="group" aria-label="Tamaño de vista">
          <button type="button" class="device-button is-selected" data-device="desktop">Desktop</button>
          <button type="button" class="device-button" data-device="mobile">Móvil · 390×844</button>
        </div>
      </aside>
      <div class="liquid-preview-shell" data-liquid-shell>
        <iframe title="Vista previa de transición líquida" sandbox="allow-scripts" data-liquid-frame></iframe>
      </div>
    </div>
  `;

  const mode = panel.querySelector<HTMLSelectElement>("[data-liquid-mode]");
  const origin = panel.querySelector<HTMLSelectElement>("[data-liquid-origin]");
  const color = panel.querySelector<HTMLInputElement>("[data-liquid-color]");
  const secondary = panel.querySelector<HTMLInputElement>("[data-liquid-secondary]");
  const logo = panel.querySelector<HTMLInputElement>("[data-liquid-logo]");
  const frame = panel.querySelector<HTMLIFrameElement>("[data-liquid-frame]");
  const shell = panel.querySelector<HTMLElement>("[data-liquid-shell]");
  const playButton = panel.querySelector<HTMLButtonElement>("[data-play-transition]");
  const deviceButtons = Array.from(panel.querySelectorAll<HTMLButtonElement>("[data-device]"));
  if (!mode || !origin || !color || !secondary || !logo || !frame || !shell || !playButton) {
    throw new Error("Liquid Loader controls were not rendered.");
  }

  let device: "desktop" | "mobile" = "desktop";
  const renderPreview = (): void => {
    const target = device === "mobile" ? "mobile" : "web";
    frame.srcdoc = generateLiquidLoader({
      target,
      mode: mode.value === "loop" ? "loop" : "transition",
      origin: origin.value === "top"
        || origin.value === "center"
        || origin.value === "icon-seed"
        ? origin.value
        : "bottom",
      color: color.value,
      secondaryColor: secondary.value,
      logoText: logo.value,
      targetLogoText: "Listo",
      autoStart: mode.value === "loop"
    }).markup;
  };
  const selectDevice = (event: Event): void => {
    const button = event.currentTarget;
    if (!(button instanceof HTMLButtonElement)) return;
    device = button.dataset.device === "mobile" ? "mobile" : "desktop";
    shell.classList.toggle("is-mobile", device === "mobile");
    for (const item of deviceButtons) {
      item.classList.toggle("is-selected", item === button);
      item.setAttribute("aria-pressed", String(item === button));
    }
    renderPreview();
  };
  const playTransition = (): void => {
    frame.contentWindow?.postMessage({ type: "liquid-loader-command", command: "play" }, "*");
  };

  mode.addEventListener("change", renderPreview);
  origin.addEventListener("change", renderPreview);
  color.addEventListener("input", renderPreview);
  secondary.addEventListener("input", renderPreview);
  logo.addEventListener("input", renderPreview);
  playButton.addEventListener("click", playTransition);
  for (const button of deviceButtons) button.addEventListener("click", selectDevice);
  renderPreview();

  return () => {
    mode.removeEventListener("change", renderPreview);
    origin.removeEventListener("change", renderPreview);
    color.removeEventListener("input", renderPreview);
    secondary.removeEventListener("input", renderPreview);
    logo.removeEventListener("input", renderPreview);
    playButton.removeEventListener("click", playTransition);
    for (const button of deviceButtons) button.removeEventListener("click", selectDevice);
    frame.srcdoc = "";
  };
}

const mounts: Record<PlaygroundTab, () => () => void> = {
  studio: mountStudio,
  camera: mountCameraRig,
  liquid: mountLiquidLoader
};
let activeCleanup: (() => void) | null = null;

const activateTab = (tab: PlaygroundTab): void => {
  activeCleanup?.();
  activeCleanup = mounts[tab]();
  for (const button of tabButtons) {
    const selected = button.dataset.tab === tab;
    button.classList.toggle("is-active", selected);
    button.setAttribute("aria-selected", String(selected));
  }
};

for (const button of tabButtons) {
  button.addEventListener("click", () => {
    const tab = button.dataset.tab;
    if (tab === "studio" || tab === "camera" || tab === "liquid") activateTab(tab);
  });
}

window.addEventListener("beforeunload", () => activeCleanup?.(), { once: true });
activateTab("studio");
