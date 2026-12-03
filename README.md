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
- `src/modules/scroll-camera-rig`: interpola posición, mirada y atmósfera según progreso normalizado; admite actos contiguos que cubren `0..1` para secuencias de escenas, presets con producto o globo/capas de nubes, y ofrece enlace a scroll DOM.
- `src/modules/atmosphere-shaders`: ofrece rayos crepusculares y capas de niebla animadas reutilizables con `ShaderMaterial`, junto con `update()` y `dispose()`. En `target: "mobile"` limita los rayos a 3 y la niebla a 2 capas.
- `src/modules/liquid-loaders-ui`: genera una plantilla HTML autocontenida con ondas SVG que cubren la pantalla y drenan para navegador o WebView móvil; `origin: "icon-seed"` inicia la transición desde el isotipo central.
- `src/modules/video-inspector`: inspecciona videos locales del workspace con `ffprobe` y extrae fotogramas JPEG con `ffmpeg`. Es un módulo Node.js, limitado a un máximo de 8 fotogramas y 640 px de ancho; requiere FFmpeg y ffprobe disponibles en `PATH`.
- `src/catalog/recipes.ts`: catálogo tipado de recetas para hardware 3D, scrollytelling terrestre y transiciones líquidas; permite filtrar por plataforma y entrega argumentos recomendados para herramientas MCP.
- `src/mcp/server.ts`: expone seis operaciones MCP, incluidas `list_visual_recipes`, `probe_video` y `extract_video_frames`.
- `playground/`: previsualización Vite de los tres módulos; `/showcase-demo.html` conecta sus efectos, `/hardware-software-resource.html` es un recurso interactivo autónomo en inglés, `/tacnalaptop-visual-resources.html` ofrece diagramas SVG y `/tacnalaptop-motion-effects.html` previsualiza un pack CSS/JS de movimiento para la exposición TacnaLaptop.

Los generadores aceptan `target: "web" | "mobile"` y ofrecen opciones tipadas para colores, iluminación, velocidad y presets. Los rayos usan planos con ruido y atenuación, no raymarching; la niebla es una aproximación multicapa optimizada para WebGL y WebView móvil. Para un entorno móvil se recomienda servir la salida del loader dentro de WebView; la exportación Lottie queda fuera de esta primera implementación. El inspector de video solo procesa archivos dentro del workspace activo; guarda los fotogramas temporalmente fuera del repo y los elimina al finalizar.

## Añadir un recurso

1. Crea el módulo bajo `src/modules/<nombre>/`.
2. Expón opciones y resultados como tipos estrictos y valida los valores de entrada.
3. Implementa la lógica independiente de UI y añade una herramienta MCP atómica si debe invocarse desde Copilot.
4. Conecta un ejemplo en `playground/` y documenta el formato de salida aquí.

## MCP en VS Code

Construye primero el proyecto (`npm run build`) y abre el workspace en VS Code. El archivo `.vscode/mcp.json` arranca `dist/mcp/server.js` mediante stdio. Antes de crear una escena visual, consulta `list_visual_recipes` y usa los parámetros recomendados. `generate_scroll_camera_scene` acepta `recipeId`, actos y los flags `enableGodRays`/`enableVolumetricFog`; `generate_3d_product_showcase` acepta `recipeId` y los mismos flags. Ambas herramientas devuelven un snippet TypeScript que importa las fábricas del proyecto. La exportación GLB se realiza desde el módulo Three.js en un entorno compatible con GLTFExporter.
