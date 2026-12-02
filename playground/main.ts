import "./style.css";
import { generateLiquidLoader } from "../src/modules/liquid-loaders-ui/index.js";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Playground root element was not found.");

app.innerHTML = `
  <main class="playground">
    <header>
      <p class="eyebrow">HerramientaProGenerarRecursos</p>
      <h1>Playground de recursos visuales</h1>
      <p>Configura el efecto líquido y previsualiza la plantilla exportable para web y móvil.</p>
    </header>
    <section class="workspace">
      <form class="controls">
        <label>Color líquido <input name="color" type="color" value="#27c2c7"></label>
        <label>Velocidad <input name="waveSpeed" type="range" min="0.1" max="5" step="0.1" value="1"></label>
        <label>Texto central <input name="logoText" type="text" value="Marca"></label>
        <label>Destino
          <select name="target"><option value="web">Web</option><option value="mobile">Móvil / WebView</option></select>
        </label>
      </form>
      <iframe title="Vista previa del loader" sandbox="allow-same-origin"></iframe>
    </section>
  </main>
`;

const form = app.querySelector<HTMLFormElement>("form");
const preview = app.querySelector<HTMLIFrameElement>("iframe");
if (!form || !preview) throw new Error("Playground controls were not rendered.");

const renderPreview = (): void => {
  const values = new FormData(form);
  const generated = generateLiquidLoader({
    color: String(values.get("color")),
    waveSpeed: Number(values.get("waveSpeed")),
    logoText: String(values.get("logoText")),
    target: values.get("target") === "mobile" ? "mobile" : "web"
  });
  preview.srcdoc = generated.markup;
};

form.addEventListener("input", renderPreview);
form.addEventListener("change", renderPreview);
renderPreview();
