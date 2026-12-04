# Instrucciones de Copilot

## Arquitectura

- Mantén los generadores en `src/modules/` y separa presentación de configuración.
- Antes de crear cualquier demo o escena visual nueva, consulta la herramienta MCP `list_visual_recipes`; elige una receta compatible y genera sus bloques mediante las herramientas MCP del proyecto en vez de escribir la escena desde cero.
- `3d-asset-studio` construye escenas Three.js y proporciona exportación GLB; `scroll-camera-rig` usa progreso normalizado para cámara; `liquid-loaders-ui` produce HTML autónomo con SVG/CSS apto para navegador y WebView.
- El servidor MCP (`src/mcp/server.ts`) debe conservar herramientas atómicas, descripciones claras y errores visibles con `isError`.
- `playground/` importa directamente los módulos para acelerar la previsualización.

## Convenciones

- Usa TypeScript estricto, tipos explícitos en APIs públicas y validación de parámetros en los límites.
- Mantén compatibilidad con `target: "web" | "mobile"`; documenta limitaciones propias del runtime móvil.
- Preserva un presupuesto de 60 fps en Web y WebView móvil; limita el `devicePixelRatio` a un máximo de `1.5` en `target: "mobile"` y `2` en `target: "web"`.
- No instancies `new Vector3()`, `new Matrix4()` ni `new Color()` dentro de bucles `update()` o `requestAnimationFrame`; reutiliza instancias preasignadas.
- Todo módulo Three.js debe exponer `dispose()` para liberar sus geometrías, materiales y texturas de GPU.
- En `target: "mobile"` no uses `MeshPhysicalMaterial` ni sombras dinámicas costosas; usa `MeshStandardMaterial` y geometrías de baja subdivisión.
- Para generar un modelo `.glb` a partir de una imagen, analiza y modela sus piezas por separado; usa subdivisiones suficientes con `shade_smooth`, biseles `BEVEL` moderados y materiales PBR con mapas procedurales empaquetados de color, rugosidad, metalicidad y relieve. Añade emisión solo a las superficies que realmente iluminan (por ejemplo, LED).
- Prioriza la fidelidad visual dentro del presupuesto de 24 000 triángulos para `web` y 14 000 para `mobile`. Genera mediante `generate_glb_with_blender` con una receta declarativa validada de `materials` y `parts`; no envíes scripts Python arbitrarios al servidor MCP.
- Blender se ejecuta en segundo plano desde `BLENDER_PATH` (entorno o `.env`), con fallback a Blender 5.3 y luego a `PATH`. El GLB final se guarda en `playground/public/` y se optimiza antes de devolverlo.
- Para Image-to-3D, `generate_glb_with_blender` puede recibir `sourceImagePath` dentro del workspace. Requiere que el usuario configure `IMAGE_TO_3D_CMD` localmente como plantilla con `{input}` y `{output}` que produzca un GLB; el bridge ejecuta el binario con argumentos separados, sin shell, y luego lo importa, centra, ajusta al presupuesto y optimiza en Blender. No inventes ni descargues motores neuronales automáticamente.
- El flujo local Image-to-3D guarda junto al GLB temporal una copia RGBA sin fondo con sufijo `.clean.png`. Si el GLB no incluye texturas y esa imagen existe, el bridge proyecta sus colores y logotipos con UV frontales ajustadas a la malla, deriva mapas PBR de rugosidad/metalicidad/relieve desde la luminancia y hornea mapas empaquetados compatibles con GLB. Conserva el presupuesto de 24 000 triángulos para web y 14 000 para móvil; si no hay imagen limpia, usa el material de respaldo existente.
- Los showcases que requieran reflejos PBR de sala deben crear primero su `WebGLRenderer` y pasarlo a `createProductShowcase({ renderer })`; selecciona `presentationPreset` global o por producto cuando la pose predeterminada no sea adecuada.
- No escribas logs ordinarios a stdout desde el servidor MCP stdio.
- Evita añadir dependencias cuando una API del proyecto existente resuelva el caso.

## Comandos

- `npm run build`: compila `src/` a `dist/`.
- `npm run dev:playground`: inicia la previsualización local Vite.
- `npm run mcp`: inicia el servidor MCP compilado.

Al añadir una herramienta MCP, actualiza el listado, el manejador de ejecución y la documentación pertinente. La función interna de Blender puede recibir un script generado por código confiable; la herramienta MCP acepta únicamente la receta de geometría/materiales validada para evitar ejecución de Python arbitrario desde clientes MCP.
