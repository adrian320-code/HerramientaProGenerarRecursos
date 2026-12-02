import { defineConfig } from "vite";

export default defineConfig({
  root: "playground",
  server: { fs: { allow: [".."] } },
  preview: { host: "127.0.0.1" },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/three/examples/")) return "three-extras";
          if (id.includes("/node_modules/three/src/")) return "three-core";
        }
      }
    }
  }
});
