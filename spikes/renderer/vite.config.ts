import { resolve } from "node:path";
import { defineConfig } from "vite";

// Cesium loads workers and assets at runtime from CESIUM_BASE_URL ("/"), so its build output
// is served as the public directory.
export default defineConfig({
  publicDir: "node_modules/cesium/Build/Cesium",
  server: {
    port: 4320,
    proxy: {
      "/api": {
        target: process.env.GROMA_API_URL ?? "http://localhost:4310",
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
  build: {
    target: "es2024",
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, "index.html"),
        three: resolve(import.meta.dirname, "three.html"),
        cesium: resolve(import.meta.dirname, "cesium.html"),
      },
    },
  },
});
