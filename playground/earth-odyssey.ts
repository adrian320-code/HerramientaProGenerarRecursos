import {
  ACESFilmicToneMapping,
  FogExp2,
  SRGBColorSpace,
  WebGLRenderer
} from "three";
import { getRecommendedPixelRatio } from "../src/core/runtime.ts";
import {
  createGodRaysRig,
  createVolumetricFogLayer
} from "../src/modules/atmosphere-shaders/index.ts";
import {
  bindLenisScroll,
  createScrollCameraRig,
  mountGlobePins
} from "../src/modules/scroll-camera-rig/index.ts";
import type { ScrollCameraRigOptions } from "../src/modules/scroll-camera-rig/index.ts";

const isMobile = window.matchMedia("(max-width: 760px)").matches;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const target = isMobile ? "mobile" : "web";
const configuration = {
  target,
  preset: "clouds-to-orbit",
  fov: 38,
  damping: 8,
  fogDensity: 0.008,
  globePins: [
    { id: "amazonas", label: "Amazonas", lat: -3, lon: -60 },
    { id: "andes", label: "Andes", lat: -13, lon: -72 },
    { id: "sahara", label: "Sahara", lat: 23, lon: 11 },
    { id: "himalaya", label: "Himalaya", lat: 28, lon: 84 }
  ],
  acts: [
    {
      id: "night-ridge",
      range: [0, 0.16],
      cameraPosition: [0, 0.35, 2.8],
      lookAt: [0, -0.85, 0],
      fogColor: "#111a24",
      fogDensity: 0.045
    },
    {
      id: "cargo-crossing",
      range: [0.16, 0.34],
      cameraPosition: [0.8, 1.35, 4.2],
      lookAt: [0, -0.92, -0.25],
      fogColor: "#294253",
      fogDensity: 0.03
    },
    {
      id: "cloudline",
      range: [0.34, 0.52],
      cameraPosition: [2.5, 2.5, 4.5],
      lookAt: [0, -0.35, 0],
      fogColor: "#617b8d",
      fogDensity: 0.035
    },
    {
      id: "earth-reveal",
      range: [0.52, 0.79],
      cameraPosition: [-3.2, 5.7, 9],
      lookAt: [-0.4, 0.25, 0],
      fogColor: "#173149",
      fogDensity: 0.012
    },
    {
      id: "forest-canopy",
      range: [0.79, 1],
      cameraPosition: [0, 2.6, 8.2],
      lookAt: [0, 0.25, -2.5],
      fogColor: "#203a31",
      fogDensity: 0.025
    }
  ],
  enableGodRays: true,
  enableVolumetricFog: true
} satisfies ScrollCameraRigOptions;

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Earth Odyssey is missing ${selector}.`);
  return element;
}

const canvas = requireElement<HTMLCanvasElement>("#world");
const loading = requireElement<HTMLElement>("#loading");
const progressFill = requireElement<HTMLElement>("#progress-fill");
const chapterNumber = requireElement<HTMLElement>("#chapter-number");
const scrollCue = requireElement<HTMLElement>("#scroll-cue");
const hotspotLayer = requireElement<HTMLElement>("#hotspot-layer");
const hotspotDetail = requireElement<HTMLElement>("#hotspot-detail");
const detailTitle = requireElement<HTMLElement>("#detail-title");
const detailCopy = requireElement<HTMLElement>("#detail-copy");
const detailClose = requireElement<HTMLButtonElement>("#detail-close");
const chapters = Array.from(document.querySelectorAll<HTMLElement>(".chapter"));

const { enableGodRays, enableVolumetricFog, ...rigOptions } = configuration;
const rig = createScrollCameraRig({
  ...rigOptions,
  enableGodRays: false,
  enableVolumetricFog: false
});
const scrollBinding = bindLenisScroll(rig, {
  lerp: reducedMotion ? 1 : 0.09,
  smoothWheel: !reducedMotion,
  respectReducedMotion: true
});
const godRays = enableGodRays ? createGodRaysRig({ target }) : null;
const fogLayer = enableVolumetricFog ? createVolumetricFogLayer({ target }) : null;
if (godRays) rig.scene.add(godRays.group);
if (fogLayer) rig.scene.add(fogLayer.group);

const pinDescriptions: Record<string, string> = {
  amazonas: "El Amazonas sostiene una de las redes de vida más diversas del planeta.",
  andes: "Los Andes conectan ecosistemas y comunidades a lo largo de toda Sudamérica.",
  sahara: "El Sahara transforma la luz, el clima y la vida en una escala continental.",
  himalaya: "Los glaciares del Himalaya alimentan ríos esenciales para millones de personas."
};
const pinOverlay = mountGlobePins(rig, hotspotLayer, (pin) => {
  detailTitle.textContent = pin.label;
  detailCopy.textContent = pinDescriptions[pin.id] ?? "Un lugar conectado con el equilibrio de nuestro planeta.";
  hotspotDetail.classList.add("is-open");
});
const closeDetails = (): void => hotspotDetail.classList.remove("is-open");
detailClose.addEventListener("click", closeDetails);

const renderer = new WebGLRenderer({
  canvas,
  antialias: !isMobile,
  alpha: false,
  powerPreference: "high-performance"
});
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.setPixelRatio(getRecommendedPixelRatio(target));

const chapterStarts = [0, 0.16, 0.34, 0.52, 0.79];
let activeChapter = -1;
let lastFrameTime = 0;
let elapsedSeconds = 0;
let frameHandle = 0;
let disposed = false;

function resize(): void {
  const width = window.innerWidth;
  const height = Math.max(1, window.innerHeight);
  renderer.setSize(width, height, false);
  rig.camera.aspect = width / height;
  rig.camera.updateProjectionMatrix();
  scrollBinding.lenis.resize();
  pinOverlay.update();
}

function updateCopy(progress: number): void {
  let chapterIndex = 0;
  for (let index = 1; index < chapterStarts.length; index += 1) {
    if (progress < chapterStarts[index]!) break;
    chapterIndex = index;
  }
  if (chapterIndex !== activeChapter) {
    activeChapter = chapterIndex;
    chapters.forEach((chapter, index) => {
      chapter.dataset.active = String(index === chapterIndex);
    });
    chapterNumber.textContent = String(chapterIndex + 1).padStart(2, "0");
  }

  progressFill.style.height = `${progress * 100}%`;
  document.body.classList.toggle("has-hotspots", progress >= 0.52 && progress < 0.9);
  scrollCue.style.opacity = progress > 0.025 ? "0" : "1";
  if (progress < 0.52 || progress >= 0.9) closeDetails();
}

function render(timeMilliseconds: number): void {
  if (disposed) return;
  const dt = lastFrameTime === 0
    ? 1 / 60
    : Math.min(Math.max(0, (timeMilliseconds - lastFrameTime) / 1000), 0.08);
  lastFrameTime = timeMilliseconds;
  elapsedSeconds += dt;
  scrollBinding.update(timeMilliseconds);
  const progress = scrollBinding.lenis.progress;
  updateCopy(progress);

  if (godRays) godRays.group.visible = progress >= 0.74;
  godRays?.update(elapsedSeconds, rig.camera);
  fogLayer?.update(progress, elapsedSeconds);
  if (fogLayer && rig.scene.fog instanceof FogExp2) {
    fogLayer.setAtmosphere(rig.scene.fog.color, rig.scene.fog.density);
  }
  pinOverlay.update();
  renderer.render(rig.scene, rig.camera);

  if (timeMilliseconds > 450) loading.classList.add("is-ready");
  frameHandle = requestAnimationFrame(render);
}

function dispose(): void {
  if (disposed) return;
  disposed = true;
  cancelAnimationFrame(frameHandle);
  window.removeEventListener("resize", resize);
  window.removeEventListener("pagehide", dispose);
  detailClose.removeEventListener("click", closeDetails);
  scrollBinding.dispose();
  pinOverlay.dispose();
  godRays?.dispose();
  fogLayer?.dispose();
  rig.dispose();
  renderer.dispose();
}

resize();
window.addEventListener("resize", resize);
window.addEventListener("pagehide", dispose, { once: true });
frameHandle = requestAnimationFrame(render);
