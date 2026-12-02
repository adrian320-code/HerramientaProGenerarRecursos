# Instrucciones de Copilot

## Arquitectura

- Mantén los generadores en `src/modules/` y separa presentación de configuración.
- `3d-asset-studio` construye escenas Three.js y proporciona exportación GLB; `scroll-camera-rig` usa progreso normalizado para cámara; `liquid-loaders-ui` produce HTML autónomo con SVG/CSS apto para navegador y WebView.
- El servidor MCP (`src/mcp/server.ts`) debe conservar herramientas atómicas, descripciones claras y errores visibles con `isError`.
- `playground/` importa directamente los módulos para acelerar la previsualización.

## Convenciones

- Usa TypeScript estricto, tipos explícitos en APIs públicas y validación de parámetros en los límites.
- Mantén compatibilidad con `target: "web" | "mobile"`; documenta limitaciones propias del runtime móvil.
- No escribas logs ordinarios a stdout desde el servidor MCP stdio.
- Evita añadir dependencias cuando una API del proyecto existente resuelva el caso.

## Comandos

- `npm run build`: compila `src/` a `dist/`.
- `npm run dev:playground`: inicia la previsualización local Vite.
- `npm run mcp`: inicia el servidor MCP compilado.

Al añadir una herramienta MCP, actualiza el listado, el manejador de ejecución y la documentación pertinente.
