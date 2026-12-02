export type RenderTarget = "web" | "mobile";
export type LiquidLoaderMode = "loop" | "transition";
export type LiquidOrigin = "bottom" | "top" | "center" | "icon-seed";

export interface LiquidLoaderOptions {
  target?: RenderTarget;
  color?: string;
  backgroundColor?: string;
  secondaryColor?: string;
  waveSpeed?: number;
  waveHeight?: number;
  logoText?: string;
  targetLogoText?: string;
  logoSvg?: string;
  durationSeconds?: number;
  mode?: LiquidLoaderMode;
  origin?: LiquidOrigin;
  autoStart?: boolean;
}

export interface LiquidLoaderResult {
  target: RenderTarget;
  markup: string;
  contentType: "text/html";
}

const SAFE_SVG_TAGS = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "rect",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "defs",
  "linearGradient",
  "radialGradient",
  "stop",
  "title",
  "desc"
]);

const SAFE_SVG_ATTRIBUTES = new Set([
  "id",
  "xmlns",
  "viewBox",
  "width",
  "height",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "d",
  "points",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-opacity",
  "opacity",
  "transform",
  "offset",
  "stop-color",
  "stop-opacity",
  "gradientUnits",
  "gradientTransform"
]);

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

function assertColor(value: string, name: string): void {
  if (!/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)) {
    throw new TypeError(`${name} must be a hexadecimal color.`);
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    };
    return entities[character]!;
  });
}

function isSafeSvgAttributeValue(name: string, value: string): boolean {
  if (name === "xmlns") return value === "http://www.w3.org/2000/svg";
  if (name === "id") return /^[-\w:.]+$/.test(value);
  if (name === "gradientUnits") return /^(?:userSpaceOnUse|objectBoundingBox)$/.test(value);
  if (name === "fill" || name === "stroke" || name === "stop-color") {
    return /^(?:none|currentColor|#[\da-f]{3,8}|[a-z]{1,20}|url\(#[-\w:.]+\))$/i.test(value);
  }
  if (name === "d" || name === "points" || name === "transform" || name === "gradientTransform") {
    return /^[\da-zA-Z\s.,()+\-]*$/.test(value);
  }
  if (name === "viewBox") return /^[\d.eE+\-\s,]+$/.test(value);
  return /^[\d.eE+\-\s%]+$/.test(value);
}

function sanitizeLogoSvg(input: string | undefined): string {
  if (!input) return "";

  const source = input
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .replace(/<(script|style|foreignObject|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  let output = "";
  let cursor = 0;
  const tagPattern = /<\/?([a-z][\w:-]*)\b([^>]*)>/gi;
  let match: RegExpExecArray | null;

  while ((match = tagPattern.exec(source)) !== null) {
    output += escapeHtml(source.slice(cursor, match.index));
    cursor = tagPattern.lastIndex;
    const tag = match[1]!;
    if (!SAFE_SVG_TAGS.has(tag)) continue;

    const closing = match[0].startsWith("</");
    if (closing) {
      output += `</${tag}>`;
      continue;
    }

    const attributes: string[] = [];
    const attributePattern = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
    let attributeMatch: RegExpExecArray | null;
    while ((attributeMatch = attributePattern.exec(match[2]!)) !== null) {
      const name = attributeMatch[1]!;
      const value = attributeMatch[2] ?? attributeMatch[3] ?? attributeMatch[4] ?? "";
      if (
        /^on/i.test(name)
        || !SAFE_SVG_ATTRIBUTES.has(name)
        || !isSafeSvgAttributeValue(name, value)
      ) {
        continue;
      }
      attributes.push(`${name}="${escapeHtml(value)}"`);
    }

    const selfClosing = match[2]!.trimEnd().endsWith("/");
    output += `<${tag}${attributes.length ? ` ${attributes.join(" ")}` : ""}${selfClosing ? " /" : ""}>`;
  }

  output += escapeHtml(source.slice(cursor));
  return /<svg(?:\s|>)/i.test(output) ? output : "";
}

function assertOption<T extends string>(value: string, choices: readonly T[], name: string): T {
  if (!choices.includes(value as T)) {
    throw new TypeError(`${name} must be one of: ${choices.join(", ")}.`);
  }
  return value as T;
}

function createControllerScript(
  mode: LiquidLoaderMode,
  autoStart: boolean,
  durationSeconds: number
): string {
  const config = JSON.stringify({ mode, autoStart, durationSeconds });
  return `<script>(function(){const c=${config},r=document.querySelector(".liquid-loader"),l=document.querySelector(".liquid-loader__logo"),from=document.querySelector(".liquid-loader__from"),to=document.querySelector(".liquid-loader__to");let active=null;const reduced=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches,duration=reduced?0:c.durationSeconds*1000,morph=reduced?0:Math.min(700,Math.max(240,duration*.3)),wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),emit=phase=>{window.dispatchEvent(new CustomEvent("liquid:"+phase));window.parent?.postMessage({type:"liquid-loader",phase},"*")};async function fill(){document.body.classList.remove("liquid-is-complete");r.classList.remove("is-looping","is-draining","is-morphing");r.classList.add("is-filled");await wait(duration+100)}async function drain(){r.classList.add("is-draining");r.classList.remove("is-filled");await wait(duration+100);document.body.classList.add("liquid-is-complete");emit("complete")}async function play(){if(active)return active;active=(async()=>{await fill();l.classList.add("is-morphing");from.classList.add("is-hidden");to.classList.add("is-visible");await wait(morph);emit("covered");await drain()})().finally(()=>{active=null});return active}window.LiquidTransition={play,fill,drain};window.addEventListener("message",event=>{const data=event.data;if(data&&data.type==="liquid-loader-command"){if(data.command==="play")void play();else if(data.command==="fill")void fill();else if(data.command==="drain")void drain()}});if(c.autoStart){if(c.mode==="loop")r.classList.add("is-looping");else void play()}})();</script>`;
}

export function generateLiquidLoader(options: LiquidLoaderOptions = {}): LiquidLoaderResult {
  const target = options.target ?? "web";
  const mode = assertOption(options.mode ?? "transition", ["loop", "transition"], "mode");
  const origin = assertOption(
    options.origin ?? "bottom",
    ["bottom", "top", "center", "icon-seed"],
    "origin"
  );
  const color = options.color ?? "#27c2c7";
  const secondaryColor = options.secondaryColor ?? color;
  const backgroundColor = options.backgroundColor ?? "#101827";
  const waveSpeed = clamp(options.waveSpeed ?? 1, 0.1, 5);
  const waveHeight = clamp(options.waveHeight ?? 18, 4, 45);
  const durationSeconds = clamp(options.durationSeconds ?? 1.8, 0.4, 10) / waveSpeed;
  const logoText = escapeHtml(options.logoText ?? "Marca");
  const targetLogoText = escapeHtml(options.targetLogoText ?? options.logoText ?? "Marca");
  const logoSvg = sanitizeLogoSvg(options.logoSvg);
  const autoStart = options.autoStart ?? true;

  assertColor(color, "color");
  assertColor(secondaryColor, "secondaryColor");
  assertColor(backgroundColor, "backgroundColor");

  const mobileViewport = target === "mobile"
    ? '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">'
    : "";
  const controller = createControllerScript(mode, autoStart, durationSeconds);
  const markup = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  ${mobileViewport}
  <meta name="theme-color" content="${backgroundColor}">
  <style>
    *{box-sizing:border-box}html,body{width:100%;height:100%;margin:0}
    body{overflow:hidden;background:${backgroundColor};font-family:system-ui,sans-serif}
    body.liquid-is-complete{background:transparent}
    .liquid-loader{--duration:${durationSeconds.toFixed(3)}s;--wave-height:${waveHeight}px;position:fixed;inset:0;overflow:hidden;isolation:isolate}
    .liquid-layer{position:absolute;inset:0;overflow:hidden;transition:clip-path var(--duration) cubic-bezier(.68,0,.24,1);will-change:clip-path}
    .liquid-layer--secondary{z-index:0;background:${secondaryColor};transition-delay:70ms}
    .liquid-layer--primary{z-index:1;background:${color}}
    .liquid-wave{position:absolute;left:-50%;width:200%;height:calc(var(--wave-height) * 2);fill:currentColor;transition:top var(--duration) cubic-bezier(.68,0,.24,1),bottom var(--duration) cubic-bezier(.68,0,.24,1);animation:wave-drift 5s linear infinite}
    .liquid-layer--secondary .liquid-wave{opacity:.82;animation-duration:6s}
    .liquid-loader__logo{position:absolute;inset:50% auto auto 50%;z-index:2;display:flex;align-items:center;gap:.45rem;transform:translate(-50%,-50%);color:#fff;font-size:clamp(1.25rem,5vw,3rem);font-weight:700;letter-spacing:.04em;text-align:center;transition:opacity 180ms ease}
    .liquid-loader__logo svg{display:block;width:1.35em;height:1.35em;flex:none}
    .liquid-loader__from,.liquid-loader__to{transition:opacity ${Math.min(700, Math.max(240, durationSeconds * 300))}ms ease,filter ${Math.min(700, Math.max(240, durationSeconds * 300))}ms ease,transform ${Math.min(700, Math.max(240, durationSeconds * 300))}ms cubic-bezier(.2,.8,.2,1)}
    .liquid-loader__from{opacity:1;filter:blur(0);transform:scale(1)}
    .liquid-loader__to{position:absolute;inset:0;opacity:0;filter:blur(8px);transform:scale(.76)}
    .liquid-loader__from.is-hidden{opacity:0;filter:blur(8px);transform:scale(1.16)}
    .liquid-loader__to.is-visible{opacity:1;filter:blur(0);transform:scale(1)}
    .is-draining .liquid-loader__logo{opacity:0}
    .is-looping .liquid-layer{animation:loop-bottom 3.6s ease-in-out infinite alternate}
    .is-looping .liquid-layer--secondary{animation-delay:80ms}
    .is-looping .liquid-wave{animation:wave-drift 5s linear infinite}
    @keyframes wave-drift{to{transform:translateX(25%)}}
    @keyframes loop-bottom{from{clip-path:inset(100% 0 0)}to{clip-path:inset(0)}}
    [data-origin="top"] .liquid-layer{clip-path:inset(0 0 100%)}
    [data-origin="top"].is-filled .liquid-layer{clip-path:inset(0)}
    [data-origin="top"] .liquid-wave{bottom:calc(-1 * var(--wave-height))}
    [data-origin="top"].is-filled .liquid-wave{bottom:calc(100% - var(--wave-height))}
    [data-origin="bottom"] .liquid-layer{clip-path:inset(100% 0 0)}
    [data-origin="bottom"].is-filled .liquid-layer{clip-path:inset(0)}
    [data-origin="bottom"] .liquid-wave{top:calc(100% - var(--wave-height))}
    [data-origin="bottom"].is-filled .liquid-wave{top:calc(-1 * var(--wave-height))}
    [data-origin="center"] .liquid-layer{clip-path:inset(50% 0)}
    [data-origin="center"].is-filled .liquid-layer{clip-path:inset(0)}
    [data-origin="center"] .liquid-layer--primary .liquid-wave{top:calc(50% - var(--wave-height))}
    [data-origin="center"].is-filled .liquid-layer--primary .liquid-wave{top:calc(-1 * var(--wave-height))}
    [data-origin="center"] .liquid-layer--secondary .liquid-wave{bottom:calc(50% - var(--wave-height))}
    [data-origin="center"].is-filled .liquid-layer--secondary .liquid-wave{bottom:calc(-1 * var(--wave-height))}
    [data-origin="icon-seed"] .liquid-layer{clip-path:circle(0% at 50% 50%)}
    [data-origin="icon-seed"].is-filled .liquid-layer{clip-path:circle(150% at 50% 50%)}
    [data-origin="icon-seed"].is-draining .liquid-layer{clip-path:ellipse(160% 0% at 50% 100%)}
    [data-origin="icon-seed"] .liquid-wave{top:calc(50% - var(--wave-height));transform:scale(.08);transform-origin:50% 50%;transition:transform var(--duration) cubic-bezier(.2,.8,.2,1)}
    [data-origin="icon-seed"].is-filled .liquid-wave{transform:scale(1)}
    [data-origin="top"].is-looping .liquid-layer{animation-name:loop-top}
    [data-origin="center"].is-looping .liquid-layer{animation-name:loop-center}
    [data-origin="icon-seed"].is-looping .liquid-layer{animation-name:loop-icon-seed}
    @keyframes loop-top{from{clip-path:inset(0 0 100%)}to{clip-path:inset(0)}}
    @keyframes loop-center{from{clip-path:inset(50% 0)}to{clip-path:inset(0)}}
    @keyframes loop-icon-seed{from{clip-path:circle(0% at 50% 50%)}to{clip-path:circle(150% at 50% 50%)}}
    @media(prefers-reduced-motion:reduce){.liquid-layer,.liquid-wave,.liquid-loader__from,.liquid-loader__to,.liquid-loader__logo{transition-duration:1ms!important}.is-looping .liquid-layer{animation-duration:12s}}
  </style>
</head>
<body>
  <main class="liquid-loader" data-origin="${origin}" role="status" aria-label="Cargando">
    <div class="liquid-layer liquid-layer--secondary" style="color:${secondaryColor}" aria-hidden="true">
      <svg class="liquid-wave" viewBox="0 0 1200 40" preserveAspectRatio="none"><path d="M0 20 Q150 0 300 20 T600 20 T900 20 T1200 20 V40 H0Z"/></svg>
    </div>
    <div class="liquid-layer liquid-layer--primary" style="color:${color}" aria-hidden="true">
      <svg class="liquid-wave" viewBox="0 0 1200 40" preserveAspectRatio="none"><path d="M0 20 Q150 0 300 20 T600 20 T900 20 T1200 20 V40 H0Z"/></svg>
    </div>
    <div class="liquid-loader__logo" aria-live="polite">
      ${logoSvg}
      <span class="liquid-loader__from">${logoText}</span>
      <span class="liquid-loader__to">${targetLogoText}</span>
    </div>
  </main>
  ${controller}
</body>
</html>`;

  return { target, markup, contentType: "text/html" };
}
