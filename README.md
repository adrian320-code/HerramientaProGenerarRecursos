# HerramientaProGenerarRecursos

Fábrica modular de recursos visuales ligeros para web y aplicaciones móviles mediante WebView. Esta fase inicial incluye generadores TypeScript, un servidor MCP local y un playground Vite.

## Requisitos

- Node.js 20 o posterior
- npm
- Blender 5.3 solo para generar modelos GLB; define `BLENDER_PATH` en `.env` o en el entorno.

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

- `src/modules/3d-asset-studio`: crea escenas Three.js con temas de estudio animados, productos intercambiables y tarjetas hotspot opcionalmente limitadas a rangos de rotación. Cuando se proporciona el renderer del consumidor, `RoomEnvironment` se procesa con PMREM para generar reflejos PBR de sala; incluye presets de pose por producto. `exportShowcaseGlb()` exporta el producto activo y `optimizeGlbBuffer()` audita y optimiza buffers GLB.
- `src/modules/3d-asset-studio/blender-bridge.ts`: ejecuta Blender sin interfaz gráfica, hornea Base Color y Roughness como PNG empaquetados con Cycles (16 muestras y denoising), aplica el presupuesto de triángulos por plataforma y optimiza el GLB resultante. La herramienta MCP recibe recetas declarativas validadas o una ruta de imagen del workspace, nunca scripts Python arbitrarios.
- `src/modules/scroll-camera-rig`: interpola posición, mirada y atmósfera según progreso normalizado; admite actos contiguos que cubren `0..1`, escenas procedurales de montaña, océano, barco, globo y bosque, y ofrece enlaces a scroll DOM o Lenis.
- `src/modules/atmosphere-shaders`: ofrece rayos crepusculares y capas de niebla animadas reutilizables con `ShaderMaterial`, junto con `update()` y `dispose()`. En `target: "mobile"` limita los rayos a 3 y la niebla a 2 capas.
- `src/modules/liquid-loaders-ui`: genera una plantilla HTML autocontenida con ondas SVG que cubren la pantalla y drenan para navegador o WebView móvil; `origin: "icon-seed"` inicia la transición desde el isotipo central.
- `src/modules/video-inspector`: inspecciona videos locales del workspace con los binarios incluidos de `ffmpeg-static`/`ffprobe-static`, con fallback a FFmpeg en `PATH`, y extrae fotogramas JPEG. Es un módulo Node.js, limitado a un máximo de 8 fotogramas y 640 px de ancho.
- `src/catalog/recipes.ts`: catálogo tipado de recetas para hardware 3D, scrollytelling terrestre y transiciones líquidas; permite filtrar por plataforma y entrega argumentos recomendados para herramientas MCP.
- `src/mcp/server.ts`: expone ocho herramientas MCP, incluidas `generate_glb_with_blender`, `list_visual_recipes`, `optimize_glb_asset`, `probe_video` y `extract_video_frames`.
- `playground/`: previsualización Vite; `/earth-odyssey.html` conecta el rig de cámara, Lenis y los shaders del proyecto; `/showcase-demo.html` presenta GPU, CPU y auriculares RGB con salas de iluminación, hotspots de materiales y modelos GLB normalizados; las rutas restantes ofrecen recursos interactivos, diagramas SVG y efectos de movimiento.

Los generadores aceptan `target: "web" | "mobile"` y ofrecen opciones tipadas para colores, iluminación, velocidad y presets. Los rayos usan planos con ruido y atenuación, no raymarching; la niebla es una aproximación multicapa optimizada para WebGL y WebView móvil. Para un entorno móvil se recomienda servir la salida del loader dentro de WebView; la exportación Lottie queda fuera de esta primera implementación. El inspector de video y el optimizador GLB solo procesan archivos dentro del workspace activo; los fotogramas extraídos se guardan temporalmente fuera del repo y se eliminan al finalizar, mientras que la optimización conserva el GLB original y escribe un archivo `.optimized.glb`. Image-to-3D es opcional: configura `IMAGE_TO_3D_CMD` con un comando local que acepte los marcadores `{input}` y `{output}` y escriba un GLB, por ejemplo `python wrapper.py --image {input} --output {output}`. El comando se inicia sin shell; la herramienta no instala ni elige automáticamente Hunyuan3D-2mini, SPAR3D u otro motor.

## Añadir un recurso

1. Crea el módulo bajo `src/modules/<nombre>/`.
2. Expón opciones y resultados como tipos estrictos y valida los valores de entrada.
3. Implementa la lógica independiente de UI y añade una herramienta MCP atómica si debe invocarse desde Copilot.
4. Conecta un ejemplo en `playground/` y documenta el formato de salida aquí.

## MCP en VS Code

Construye primero el proyecto (`npm run build`) y abre el workspace en VS Code. El archivo `.vscode/mcp.json` arranca `dist/mcp/server.js` mediante stdio. Antes de crear una escena visual, consulta `list_visual_recipes` y usa los parámetros recomendados. `generate_scroll_camera_scene` acepta `recipeId`, actos y los flags `enableGodRays`/`enableVolumetricFog`; `generate_3d_product_showcase` acepta `recipeId`, presets de presentación y los mismos flags. Ambas herramientas devuelven un snippet TypeScript que importa las fábricas del proyecto. `generate_glb_with_blender` acepta un modelo declarativo con piezas, curvas y materiales PBR, o `sourceImagePath` con un motor local configurado mediante `IMAGE_TO_3D_CMD`; guarda el GLB optimizado en `playground/public/` (24 000 triángulos para web y 14 000 para móvil). Blender se busca en `BLENDER_PATH`, en `.env`, en la ruta estándar de Blender 5.3 y finalmente en `PATH`.
