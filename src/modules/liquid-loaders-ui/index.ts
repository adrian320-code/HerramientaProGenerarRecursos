export type RenderTarget = "web" | "mobile";

export interface LiquidLoaderOptions {
  target?: RenderTarget;
  color?: string;
  backgroundColor?: string;
  waveSpeed?: number;
  waveHeight?: number;
  logoText?: string;
  durationSeconds?: number;
}

export interface LiquidLoaderResult {
  target: RenderTarget;
  markup: string;
  contentType: "text/html";
}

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

export function generateLiquidLoader(options: LiquidLoaderOptions = {}): LiquidLoaderResult {
  const target = options.target ?? "web";
  const color = options.color ?? "#27c2c7";
  const backgroundColor = options.backgroundColor ?? "#101827";
  const waveSpeed = clamp(options.waveSpeed ?? 1, 0.1, 5);
  const waveHeight = clamp(options.waveHeight ?? 18, 4, 45);
  const durationSeconds = clamp(options.durationSeconds ?? 1.8, 0.4, 10);
  const logoText = escapeHtml(options.logoText ?? "Marca");

  assertColor(color, "color");
  assertColor(backgroundColor, "backgroundColor");

  const animationDuration = `${(durationSeconds / waveSpeed).toFixed(2)}s`;
  const mobileViewport = target === "mobile" ? '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">' : "";
  const markup = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  ${mobileViewport}
  <meta name="theme-color" content="${backgroundColor}">
  <style>
    *{box-sizing:border-box}html,body{width:100%;height:100%;margin:0}
    body{display:grid;place-items:center;overflow:hidden;background:${backgroundColor};font-family:system-ui,sans-serif}
    .liquid-loader{position:relative;width:100%;height:100%;min-height:180px;overflow:hidden;isolation:isolate;background:${backgroundColor}}
    .liquid-loader__fill{position:absolute;inset:0;background:${color};clip-path:inset(100% 0 0);animation:liquid ${animationDuration} ease-in-out infinite}
    .liquid-loader__wave{position:absolute;top:-${waveHeight}px;left:-50%;width:200%;height:${waveHeight * 2}px;fill:${color};animation:wave ${animationDuration} linear infinite}
    .liquid-loader__logo{position:absolute;inset:50% auto auto 50%;z-index:1;transform:translate(-50%,-50%);color:#fff;font-size:clamp(1.25rem,5vw,3rem);font-weight:700;letter-spacing:.04em;animation:logo ${animationDuration} ease-in-out infinite}
    @keyframes wave{to{transform:translateX(25%)}}@keyframes liquid{0%,100%{clip-path:inset(100% 0 0)}38%,62%{clip-path:inset(0)}}@keyframes logo{0%,100%{transform:translate(-50%,-50%) scale(.92);opacity:.7}38%,62%{transform:translate(-50%,-50%) scale(1.08);opacity:1}}
    @media(prefers-reduced-motion:reduce){.liquid-loader__fill,.liquid-loader__wave,.liquid-loader__logo{animation-duration:12s}}
  </style>
</head>
<body>
  <main class="liquid-loader" role="status" aria-label="Cargando">
    <div class="liquid-loader__fill">
      <svg class="liquid-loader__wave" viewBox="0 0 1200 40" preserveAspectRatio="none" aria-hidden="true"><path d="M0 20 Q150 0 300 20 T600 20 T900 20 T1200 20 V40 H0Z"/></svg>
    </div>
    <div class="liquid-loader__logo">${logoText}</div>
  </main>
</body>
</html>`;

  return { target, markup, contentType: "text/html" };
}
