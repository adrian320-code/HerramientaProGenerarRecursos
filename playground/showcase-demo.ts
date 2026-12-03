import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  Vector2,
  WebGLRenderer
} from "three";
import { getRecommendedPixelRatio } from "../src/core/runtime.js";
import {
  createProductShowcase,
  loadNormalizedGlb,
  mountHotspotCards
} from "../src/modules/3d-asset-studio/index.js";
import type {
  HotspotConfig,
  ProductShowcaseOptions,
} from "../src/modules/3d-asset-studio/index.js";

type RoomId = "gpu" | "cpu" | "peripheral";
type SceneId = "hub" | RoomId;

interface RoomInfo {
  id: RoomId;
  room: string;
  theme: string;
  kicker: string;
  title: string;
  description: string;
  notes: string;
  spinSeconds: number;
}

function requiredElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Showcase element not found: ${selector}`);
  return element;
}

function createCpuModel(): Group {
  const cpu = new Group();
  cpu.name = "procedural_cpu";
  const boardMaterial = new MeshStandardMaterial({
    color: "#18242e",
    metalness: 0.62,
    roughness: 0.38
  });
  const chipMaterial = new MeshStandardMaterial({
    color: "#252a31",
    metalness: 0.72,
    roughness: 0.24
  });
  const accentMaterial = new MeshStandardMaterial({
    color: "#76c9d0",
    metalness: 0.52,
    roughness: 0.31
  });

  const board = new Mesh(new BoxGeometry(1.48, 0.12, 1.48), boardMaterial);
  board.position.y = -0.91;
  const packageFrame = new Mesh(new BoxGeometry(0.94, 0.2, 0.94), chipMaterial);
  packageFrame.position.y = -0.72;
  const heatSpreader = new Mesh(new BoxGeometry(0.8, 0.1, 0.8), accentMaterial);
  heatSpreader.position.y = -0.57;
  cpu.add(board, packageFrame, heatSpreader);

  const contactMaterial = new MeshStandardMaterial({
    color: "#d3b46d",
    metalness: 0.76,
    roughness: 0.26
  });
  const contacts = new InstancedMesh(
    new BoxGeometry(0.07, 0.035, 0.07),
    contactMaterial,
    16
  );
  const contactTransform = new Matrix4();
  let contactIndex = 0;
  for (let row = 0; row < 4; row += 1) {
    for (let column = 0; column < 4; column += 1) {
      contactTransform.makeTranslation(
        -0.27 + column * 0.18,
        -0.995,
        -0.27 + row * 0.18
      );
      contacts.setMatrixAt(contactIndex, contactTransform);
      contactIndex += 1;
    }
  }
  contacts.instanceMatrix.needsUpdate = true;
  cpu.add(contacts);
  return cpu;
}

function createPeripheralModel(): Group {
  const headphones = new Group();
  headphones.name = "rgb_headphones";
  return headphones;
}

const productStage = requiredElement<HTMLElement>("[data-product-stage]");
const productCanvas = requiredElement<HTMLCanvasElement>("[data-product-canvas]");
const loadingMessage = requiredElement<HTMLElement>("[data-loading]");
const stageProductLabel = requiredElement<HTMLElement>("[data-stage-product]");
const themeLabel = requiredElement<HTMLElement>("[data-theme-label]");
const roomIndexLabel = requiredElement<HTMLElement>("[data-room-index]");
const roomKicker = requiredElement<HTMLElement>("[data-room-kicker]");
const roomTitle = requiredElement<HTMLElement>("[data-room-title]");
const roomDescription = requiredElement<HTMLElement>("[data-room-description]");
const techNotes = requiredElement<HTMLElement>("[data-tech-notes]");
const sequenceHint = requiredElement<HTMLElement>("[data-sequence-hint]");
const wallCopy = requiredElement<HTMLElement>("[data-wall-copy]");
const editableWall = requiredElement<HTMLElement>("[data-editable-wall]");
const shareStatus = requiredElement<HTMLElement>("[data-share-status]");
const fpsLabel = requiredElement<HTMLElement>("[data-fps]");
const drawCallsLabel = requiredElement<HTMLElement>("[data-draw-calls]");
const enterButton = requiredElement<HTMLButtonElement>("[data-enter-product]");
const previousButton = requiredElement<HTMLButtonElement>("[data-previous-room]");
const nextButton = requiredElement<HTMLButtonElement>("[data-next-room]");
const shareButton = requiredElement<HTMLButtonElement>("[data-share]");
const motionToggle = requiredElement<HTMLButtonElement>("[data-motion-toggle]");
const variantButtons = Array.from(
  document.querySelectorAll<HTMLButtonElement>("[data-gpu-variant]")
);

const rooms: readonly RoomInfo[] = [
  {
    id: "gpu",
    room: "CRIMSON STAGE",
    theme: "CRIMSON",
    kicker: "CRIMSON STAGE · 01",
    title: "GPU / RED ROOM",
    description: "Rotating hardware study under vertical red neon and a crimson key light.",
    notes: "DUAL-FAN THERMAL ARRAY<br />PCI EXPRESS · HIGH AIRFLOW<br />ENGINEERED FOR COMPUTE",
    spinSeconds: 38
  },
  {
    id: "cpu",
    room: "OBSIDIAN STAGE",
    theme: "OBSIDIAN",
    kicker: "OBSIDIAN STAGE · 02",
    title: "CPU / CORE STUDY",
    description: "A precision-lit processor on an obsidian typography wall.",
    notes: "MULTI-CORE PROCESSING<br />THERMAL CONTACT ARRAY<br />COMPUTE · CACHE · CONTROL",
    spinSeconds: 46
  },
  {
    id: "peripheral",
    room: "STUDIO WHITE",
    theme: "STUDIO WHITE",
    kicker: "STUDIO WHITE · 03",
    title: "HEADPHONES / RGB",
    description: "A quiet white studio for the RGB headphone materials, cushioning and carbon-weave headband.",
    notes: "PADDED CARBON-WEAVE BAND<br />BRUSHED METAL · ACOUSTIC MESH<br />GRADIENT RGB SHELL",
    spinSeconds: 52
  }
];

const gpuVariantModels = new Group();
gpuVariantModels.name = "gpu_model_variants";
const gpuModel = new Group();
gpuModel.name = "gpu_product";
const cpuModel = createCpuModel();
const peripheralModel = createPeripheralModel();
const products: NonNullable<ProductShowcaseOptions["products"]> = [
  {
    id: "gpu",
    name: "GPU",
    color: "#263746",
    rimColor: "#ff3d57",
    theme: "dark-crimson",
    model: gpuModel
  },
  {
    id: "cpu",
    name: "CPU",
    color: "#1c2431",
    rimColor: "#38bdf8",
    theme: "dark-cyan",
    model: cpuModel
  },
  {
    id: "peripheral",
    name: "RGB Headphones",
    color: "#d4d4d4",
    rimColor: "#111111",
    theme: "light-studio",
    presentationPreset: "three-quarter-hero",
    model: peripheralModel
  }
];

const hotspotConfigs: HotspotConfig[] = [
  { id: "thermal", label: "Thermal array", productId: "gpu", position: [0.62, 0.43, 0.3] },
  { id: "power", label: "Power delivery", productId: "gpu", position: [-0.62, -0.1, 0.36] },
  {
    id: "carbon-weave",
    label: "Carbon fiber weave headband",
    productId: "peripheral",
    position: [0, 0.87, 0.12]
  },
  {
    id: "gradient-shell",
    label: "Gradient LED shell",
    productId: "peripheral",
    position: [0.68, -0.55, 0.55]
  },
  {
    id: "mesh-cushion",
    label: "Textured mesh cushion",
    productId: "peripheral",
    position: [-0.68, -0.55, 0.34]
  }
];
const target = window.matchMedia("(max-width: 760px)").matches ? "mobile" : "web";
const renderer = new WebGLRenderer({
  canvas: productCanvas,
  antialias: target === "web",
  alpha: true,
  powerPreference: "high-performance"
});
renderer.setPixelRatio(Math.min(
  getRecommendedPixelRatio(target),
  target === "mobile" ? 1.25 : 1.5
));
renderer.setClearColor(0x000000, 0);
const showcase = createProductShowcase({
  target,
  renderer,
  products,
  hotspots: hotspotConfigs,
  theme: "dark-crimson",
  productColor: "#263746",
  rimLightColor: "#ff3d57",
  lightIntensity: 2.4,
  addReflectiveFloor: true,
  addAmbientFog: true,
  fogColor: "#180d17",
  fogDensity: 0.008,
  transparentBackground: true,
  enableGodRays: false,
  enableVolumetricFog: false
});
showcase.setDisplayMode("lineup");
const hotspotOverlay = mountHotspotCards(showcase, productStage);
const raycaster = new Raycaster();
const pointerNdc = new Vector2();
const roomIndexById = new Map<RoomId, number>(
  rooms.map((room, index) => [room.id, index])
);

let selectedProductId: RoomId = "gpu";
let activeRoomIndex = -1;
let transitionTimers: number[] = [];
let currentGpuVariant: "full" | "compact" = "full";
let roomElapsedSeconds = 0;
let previousTime = 0;
let nextFrameAt = 0;
const targetFrameInterval = 1000 / 60;
let sampledFrames = 0;
let sampleStartedAt = performance.now();
let animationFrame = 0;
let isDisposed = false;
let motionEnabled = true;
let isDragging = false;
let suppressNextClick = false;
let dragPointerId = -1;
let dragStartX = 0;
let dragStartProgress = 0;
let lastWheelAt = 0;

const cancelTransitions = (): void => {
  for (const timer of transitionTimers) window.clearTimeout(timer);
  transitionTimers = [];
};

const updateHubUI = (): void => {
  productStage.dataset.scene = "hub";
  document.documentElement.dataset.theme = "crimson";
  roomIndexLabel.textContent = "00 / HUB";
  themeLabel.textContent = "CRIMSON HUB";
  stageProductLabel.textContent = "PRODUCT LINEUP";
  sequenceHint.textContent = "Click a model or select a product, then enter the studio.";
};

const showHub = (): void => {
  cancelTransitions();
  activeRoomIndex = -1;
  roomElapsedSeconds = 0;
  showcase.setDisplayMode("lineup");
  showcase.setScrollRotation(0);
  updateHubUI();
};

const activateRoom = (index: number): void => {
  const room = rooms[index];
  if (!room) throw new RangeError(`Unknown room index: ${index}`);
  selectedProductId = room.id;
  showcase.selectProduct(room.id);
  showcase.setDisplayMode("single");
  activeRoomIndex = index;
  roomElapsedSeconds = 0;
  productStage.dataset.scene = room.id;
  document.documentElement.dataset.theme = room.id === "peripheral" ? "white" : "dark";
  roomIndexLabel.textContent = `0${index + 1} / 03`;
  themeLabel.textContent = room.theme;
  stageProductLabel.textContent = room.id === "peripheral" ? "HEADPHONES" : room.id.toUpperCase();
  roomKicker.textContent = room.kicker;
  roomTitle.textContent = room.title;
  roomDescription.textContent = room.description;
  techNotes.innerHTML = room.notes;
  sequenceHint.textContent = room.id === "peripheral"
    ? "Edit the wall typography, then share or download the current 3D view."
    : "Drag to rotate · Scroll or use the arrows to visit the next product.";
  hotspotOverlay.update();
};

const chooseProduct = (id: RoomId): void => {
  selectedProductId = id;
  showcase.selectProduct(id);
  stageProductLabel.textContent = id === "peripheral" ? "HEADPHONES" : id.toUpperCase();
};

const enterRoom = (index: number, withHubTransition: boolean): void => {
  const room = rooms[index];
  if (!room) return;
  cancelTransitions();

  if (!withHubTransition || activeRoomIndex < 0) {
    chooseProduct(room.id);
    activateRoom(index);
    return;
  }

  activeRoomIndex = -1;
  showcase.setDisplayMode("lineup");
  showcase.setScrollRotation(0);
  productStage.dataset.scene = "hub";
  document.documentElement.dataset.theme = "crimson";
  roomIndexLabel.textContent = "00 / HUB";
  themeLabel.textContent = "CRIMSON HUB";
  stageProductLabel.textContent = "PRODUCT LINEUP";
  sequenceHint.textContent = `Returning to lineup · loading ${room.id.toUpperCase()}.`;
  productStage.classList.remove("is-glitching");

  transitionTimers.push(window.setTimeout(() => {
    if (isDisposed) return;
    chooseProduct(room.id);
    productStage.classList.add("is-glitching");
  }, 155));
  transitionTimers.push(window.setTimeout(() => {
    if (isDisposed) return;
    productStage.classList.remove("is-glitching");
    activateRoom(index);
  }, 600));
  transitionTimers.push(window.setTimeout(() => {
    productStage.classList.remove("is-glitching");
  }, 700));
};

const navigateForward = (): void => {
  if (activeRoomIndex < 0) {
    const selectedIndex = roomIndexById.get(selectedProductId) ?? 0;
    enterRoom(selectedIndex, false);
    return;
  }
  const nextIndex = activeRoomIndex + 1;
  if (nextIndex < rooms.length) enterRoom(nextIndex, true);
  else showHub();
};

const navigateBackward = (): void => {
  if (activeRoomIndex < 0) return;
  const previousIndex = activeRoomIndex - 1;
  if (previousIndex < 0) showHub();
  else enterRoom(previousIndex, true);
};

const resize = (): void => {
  const bounds = productStage.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  renderer.setSize(bounds.width, bounds.height, false);
  showcase.camera.aspect = bounds.width / bounds.height;
  showcase.camera.updateProjectionMatrix();
};
const resizeObserver = new ResizeObserver(resize);
resizeObserver.observe(productStage);
resize();

const updateVariantButtons = (): void => {
  for (const button of variantButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.gpuVariant === currentGpuVariant));
    if (target === "mobile" && button.dataset.gpuVariant === "full") {
      button.hidden = true;
    }
  }
};

const handleVariantClick = (event: Event): void => {
  const button = event.currentTarget;
  if (!(button instanceof HTMLButtonElement)) return;
  const variant = button.dataset.gpuVariant;
  if (variant !== "full" && variant !== "compact") return;
  currentGpuVariant = variant;
  const fullModel = gpuVariantModels.children[0];
  const compactModel = gpuVariantModels.children[1];
  if (!fullModel || !compactModel) return;
  fullModel.visible = variant === "full";
  compactModel.visible = variant === "compact";
  updateVariantButtons();
};
for (const button of variantButtons) button.addEventListener("click", handleVariantClick);

enterButton.addEventListener("click", navigateForward);
previousButton.addEventListener("click", navigateBackward);
nextButton.addEventListener("click", navigateForward);

const handleStageClick = (event: MouseEvent): void => {
  if (suppressNextClick) {
    suppressNextClick = false;
    return;
  }
  if (activeRoomIndex >= 0) return;
  if (event.target instanceof Element && event.target.closest("button,[contenteditable='true']")) return;
  const bounds = productCanvas.getBoundingClientRect();
  pointerNdc.set(
    ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
    -((event.clientY - bounds.top) / bounds.height) * 2 + 1
  );
  raycaster.setFromCamera(pointerNdc, showcase.camera);
  showcase.camera.updateMatrixWorld();
  const productsInScene = showcase.getProducts();
  for (const product of productsInScene) {
    const hits = raycaster.intersectObject(product.model, true);
    if (hits.length === 0) continue;
    if (product.id === "gpu" || product.id === "cpu" || product.id === "peripheral") {
      const roomIndex = roomIndexById.get(product.id);
      if (roomIndex !== undefined) enterRoom(roomIndex, false);
      return;
    }
  }
};
productStage.addEventListener("click", handleStageClick);

const handleWheel = (event: WheelEvent): void => {
  if (event.target instanceof HTMLElement && event.target.isContentEditable) return;
  event.preventDefault();
  const now = performance.now();
  if (now - lastWheelAt < 700) return;
  lastWheelAt = now;
  if (event.deltaY > 0) navigateForward();
  else if (event.deltaY < 0) navigateBackward();
};
productStage.addEventListener("wheel", handleWheel, { passive: false });

const handlePointerDown = (event: PointerEvent): void => {
  if (event.button !== 0) return;
  if (event.target instanceof Element && event.target.closest("button,[contenteditable='true']")) return;
  isDragging = true;
  suppressNextClick = false;
  dragPointerId = event.pointerId;
  dragStartX = event.clientX;
  dragStartProgress = showcase.getRotationProgress();
  productStage.setPointerCapture(event.pointerId);
};
const handlePointerMove = (event: PointerEvent): void => {
  const bounds = productStage.getBoundingClientRect();
  if (bounds.width > 0 && bounds.height > 0) {
    showcase.setPointerParallax(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -(((event.clientY - bounds.top) / bounds.height) * 2 - 1)
    );
  }
  if (!isDragging || event.pointerId !== dragPointerId || !productStage.clientWidth) return;
  if (Math.abs(event.clientX - dragStartX) > 5) suppressNextClick = true;
  const progress = dragStartProgress + (event.clientX - dragStartX) / productStage.clientWidth;
  showcase.setScrollRotation(progress);
};
const handlePointerLeave = (): void => showcase.setPointerParallax(0, 0);
const handlePointerEnd = (event: PointerEvent): void => {
  if (event.pointerId === dragPointerId) {
    isDragging = false;
    dragPointerId = -1;
  }
};
productStage.addEventListener("pointerdown", handlePointerDown);
productStage.addEventListener("pointermove", handlePointerMove);
productStage.addEventListener("pointerleave", handlePointerLeave);
productStage.addEventListener("pointerup", handlePointerEnd);
productStage.addEventListener("pointercancel", handlePointerEnd);

const handleEditableInput = (): void => {
  const enteredName = editableWall.textContent?.trim().slice(0, 40) || "YOUR NAME";
  const safeName = enteredName.toUpperCase();
  wallCopy.textContent = `${safeName}　${safeName}　${safeName}\n${safeName}　${safeName}`;
};
editableWall.addEventListener("input", handleEditableInput);

const handleShare = async (): Promise<void> => {
  shareStatus.textContent = "CAPTURING VIEW…";
  renderer.render(showcase.scene, showcase.camera);
  const captureCanvas = document.createElement("canvas");
  captureCanvas.width = productCanvas.width;
  captureCanvas.height = productCanvas.height;
  const context = captureCanvas.getContext("2d");
  if (!context) {
    shareStatus.textContent = "CAPTURE FAILED · CANVAS UNAVAILABLE";
    return;
  }
  const currentScene = productStage.dataset.scene;
  context.fillStyle = currentScene === "peripheral"
    ? "#efefef"
    : currentScene === "cpu"
      ? "#090b0f"
      : "#100a0e";
  context.fillRect(0, 0, captureCanvas.width, captureCanvas.height);
  if (currentScene === "cpu" || currentScene === "peripheral") {
    context.fillStyle = currentScene === "peripheral"
      ? "rgba(17,17,17,.08)"
      : "rgba(226,234,239,.13)";
    context.font = `850 ${Math.max(28, captureCanvas.width * 0.075)}px ${getComputedStyle(wallCopy).fontFamily}`;
    context.textAlign = "center";
    const lines = wallCopy.textContent?.split("\n") ?? [];
    lines.forEach((line, index) => {
      context.fillText(line, captureCanvas.width / 2, captureCanvas.height * (0.34 + index * 0.2));
    });
  }
  context.drawImage(productCanvas, 0, 0);
  context.fillStyle = currentScene === "peripheral" ? "#111" : "#f5f4f2";
  context.font = `700 ${Math.max(12, captureCanvas.width * 0.018)}px ${getComputedStyle(wallCopy).fontFamily}`;
  context.textAlign = "left";
  context.fillText(roomTitle.textContent ?? "HARDWARE STUDIO", 28, 38);
  const image = await new Promise<Blob | null>((resolve) => {
    captureCanvas.toBlob(resolve, "image/png");
  });
  if (!image) {
    shareStatus.textContent = "CAPTURE FAILED · TRY AGAIN";
    return;
  }

  try {
    if (navigator.clipboard && typeof ClipboardItem !== "undefined") {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": image })]);
      shareStatus.textContent = "3D VIEW COPIED";
      return;
    }
  } catch {
    // Clipboard access may be unavailable outside a secure, user-approved context.
  }

  const downloadUrl = URL.createObjectURL(image);
  const downloadLink = document.createElement("a");
  downloadLink.href = downloadUrl;
  downloadLink.download = "hardware-studio-view.png";
  downloadLink.click();
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  shareStatus.textContent = "VIEW DOWNLOADED AS PNG";
};
const handleShareClick = (): void => {
  void handleShare();
};
shareButton.addEventListener("click", handleShareClick);

const handleMotionToggle = (): void => {
  motionEnabled = motionToggle.getAttribute("aria-pressed") !== "true";
  motionToggle.setAttribute("aria-pressed", String(motionEnabled));
  motionToggle.textContent = motionEnabled ? "MOTION ON" : "MOTION OFF";
  showcase.setIdleMotionEnabled(motionEnabled);
  document.documentElement.classList.toggle("motion-paused", !motionEnabled);
};
motionToggle.addEventListener("click", handleMotionToggle);

const handleKeyDown = (event: KeyboardEvent): void => {
  if (event.target instanceof HTMLElement && event.target.isContentEditable) return;
  if (event.key === "ArrowRight") navigateForward();
  if (event.key === "ArrowLeft") navigateBackward();
  if (event.key === "Enter" && activeRoomIndex < 0) navigateForward();
};
window.addEventListener("keydown", handleKeyDown);

const renderFrame = (time: number): void => {
  if (nextFrameAt !== 0 && time < nextFrameAt - 0.1) {
    animationFrame = requestAnimationFrame(renderFrame);
    return;
  }
  const dt = previousTime === 0 ? 0 : Math.min((time - previousTime) / 1000, 0.05);
  previousTime = time;
  if (nextFrameAt === 0 || time - nextFrameAt > targetFrameInterval * 4) {
    nextFrameAt = time;
  }
  nextFrameAt += targetFrameInterval;
  while (nextFrameAt <= time) nextFrameAt += targetFrameInterval;
  if (!document.hidden) {
    if (motionEnabled && activeRoomIndex >= 0 && !isDragging) {
      const room = rooms[activeRoomIndex]!;
      roomElapsedSeconds += dt;
      showcase.setScrollRotation((roomElapsedSeconds / room.spinSeconds) % 1);
    }
    showcase.update(dt);
    hotspotOverlay.update();
    renderer.render(showcase.scene, showcase.camera);
    sampledFrames += 1;
    if (time - sampleStartedAt >= 500) {
      fpsLabel.textContent = `${Math.round(sampledFrames * 1000 / (time - sampleStartedAt))} FPS`;
      drawCallsLabel.textContent = `${renderer.info.render.calls} CALLS`;
      sampledFrames = 0;
      sampleStartedAt = time;
    }
  }
  if (!isDisposed) animationFrame = requestAnimationFrame(renderFrame);
};

const cleanup = (): void => {
  if (isDisposed) return;
  isDisposed = true;
  cancelAnimationFrame(animationFrame);
  cancelTransitions();
  resizeObserver.disconnect();
  for (const button of variantButtons) button.removeEventListener("click", handleVariantClick);
  enterButton.removeEventListener("click", navigateForward);
  previousButton.removeEventListener("click", navigateBackward);
  nextButton.removeEventListener("click", navigateForward);
  productStage.removeEventListener("click", handleStageClick);
  productStage.removeEventListener("wheel", handleWheel);
  productStage.removeEventListener("pointerdown", handlePointerDown);
  productStage.removeEventListener("pointermove", handlePointerMove);
  productStage.removeEventListener("pointerleave", handlePointerLeave);
  productStage.removeEventListener("pointerup", handlePointerEnd);
  productStage.removeEventListener("pointercancel", handlePointerEnd);
  editableWall.removeEventListener("input", handleEditableInput);
  shareButton.removeEventListener("click", handleShareClick);
  motionToggle.removeEventListener("click", handleMotionToggle);
  window.removeEventListener("keydown", handleKeyDown);
  hotspotOverlay.dispose();
  showcase.dispose();
  renderer.dispose();
};
window.addEventListener("pagehide", cleanup, { once: true });

const loadAndStart = async (): Promise<void> => {
  try {
    const [fullGpu, compactGpu, headphones] = await Promise.all([
      loadNormalizedGlb("/rtx4070-real.glb", 2.25),
      loadNormalizedGlb("/gpu_compacta.glb", 1.95),
      loadNormalizedGlb("/headphones-rgb.glb", 2.4)
    ]);
    fullGpu.name = "gpu_rtx4070";
    compactGpu.name = "gpu_compact";
    headphones.name = "headphones_rgb";
    currentGpuVariant = target === "mobile" ? "compact" : "full";
    fullGpu.visible = currentGpuVariant === "full";
    compactGpu.visible = currentGpuVariant === "compact";
    gpuVariantModels.add(fullGpu, compactGpu);
    gpuModel.add(gpuVariantModels);
    peripheralModel.add(headphones);
    loadingMessage.hidden = true;
    showHub();
    updateVariantButtons();
    animationFrame = requestAnimationFrame(renderFrame);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown model loading error.";
    loadingMessage.textContent = `Could not load the studio models. Check that public/rtx4070-real.glb, public/gpu_compacta.glb and public/headphones-rgb.glb are available. ${detail}`;
    loadingMessage.setAttribute("aria-live", "assertive");
  }
};

void loadAndStart();
