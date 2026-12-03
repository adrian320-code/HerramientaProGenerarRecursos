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
- No escribas logs ordinarios a stdout desde el servidor MCP stdio.
- Evita añadir dependencias cuando una API del proyecto existente resuelva el caso.

## Comandos

- `npm run build`: compila `src/` a `dist/`.
- `npm run dev:playground`: inicia la previsualización local Vite.
- `npm run mcp`: inicia el servidor MCP compilado.

Al añadir una herramienta MCP, actualiza el listado, el manejador de ejecución y la documentación pertinente.
