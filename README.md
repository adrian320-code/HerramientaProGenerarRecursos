# HerramientaProGenerarRecursos

Fábrica modular de recursos visuales ligeros para web y aplicaciones móviles mediante WebView. Esta fase inicial incluye generadores TypeScript, un servidor MCP local y un playground Vite.

## Requisitos

- Node.js 20 o posterior
- npm

## Instalación y comandos

```sh
npm install
npm run build
npm run dev:playground
```

Para empaquetar el servidor MCP:

```sh
npm run build
npm run mcp
```

El servidor usa transporte stdio; no imprime logs informativos en stdout para no interferir con el protocolo. La configuración de VS Code está en `.vscode/mcp.json`.

## Módulos

- `src/modules/3d-asset-studio`: crea escenas Three.js con temas de estudio animados, productos intercambiables y tarjetas hotspot opcionalmente limitadas a rangos de rotación. `exportShowcaseGlb()` exporta el producto activo como GLB desde un entorno con APIs de navegador.
- `src/modules/scroll-camera-rig`: interpola posición y orientación de cámara según progreso normalizado, incluye presets con producto o globo/capas de nubes, y ofrece enlace a scroll DOM.
- `src/modules/liquid-loaders-ui`: genera una plantilla HTML autocontenida con ondas SVG que cubren la pantalla y drenan para navegador o WebView móvil; `origin: "icon-seed"` inicia la transición desde el isotipo central.
- `src/mcp/server.ts`: expone las tres operaciones como herramientas MCP.
- `playground/`: previsualización Vite de los tres módulos; `/showcase-demo.html` conecta sus efectos, `/hardware-software-resource.html` es un recurso interactivo autónomo en inglés, `/tacnalaptop-visual-resources.html` ofrece diagramas SVG y `/tacnalaptop-motion-effects.html` previsualiza un pack CSS/JS de movimiento para la exposición TacnaLaptop.

Los generadores aceptan `target: "web" | "mobile"` y ofrecen opciones tipadas para colores, iluminación, velocidad y presets. Para un entorno móvil se recomienda servir la salida del loader dentro de WebView; la exportación Lottie queda fuera de esta primera implementación.

## Añadir un recurso

1. Crea el módulo bajo `src/modules/<nombre>/`.
2. Expón opciones y resultados como tipos estrictos y valida los valores de entrada.
3. Implementa la lógica independiente de UI y añade una herramienta MCP atómica si debe invocarse desde Copilot.
4. Conecta un ejemplo en `playground/` y documenta el formato de salida aquí.

## MCP en VS Code

Construye primero el proyecto (`npm run build`) y abre el workspace en VS Code. El archivo `.vscode/mcp.json` arranca `dist/mcp/server.js` mediante stdio. Las herramientas generan HTML del loader y descripciones JSON de las escenas Three.js/cámara; la exportación GLB se realiza desde el módulo Three.js en un entorno compatible con GLTFExporter.
