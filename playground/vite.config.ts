import { defineConfig } from "vite";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const playgroundRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root: playgroundRoot,
  server: { fs: { allow: [".."] } },
  preview: { host: "127.0.0.1" },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/three/examples/")) return "three-extras";
          if (id.includes("/node_modules/three/src/")) return "three-core";
        }
      },
      input: {
        main: resolve(playgroundRoot, "index.html"),
        showcaseDemo: resolve(playgroundRoot, "showcase-demo.html")
      }
    }
  }
});
