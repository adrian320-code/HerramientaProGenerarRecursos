import { defineConfig } from "vite";

export default defineConfig({
  root: "playground",
  server: { fs: { allow: [".."] } },
  preview: { host: "127.0.0.1" }
});
