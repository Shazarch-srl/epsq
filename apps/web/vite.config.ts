import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In Docker the API runs in the `server` container; on the host it runs on localhost.
const apiUrl = process.env.EPSQ_API_URL ?? "http://localhost:4310";

export default defineConfig({
  plugins: [react()],
  build: {
    license: { fileName: "third-party-licenses.txt" },
    // The editor, and EPSq Desktop's start screen (ADR-0030).
    rollupOptions: { input: { main: "index.html", start: "start.html" } },
  },
  server: {
    port: 4300,
    // Same path as production (nginx): the editor calls /api/... and the prefix is stripped.
    proxy: { "/api": { target: apiUrl, rewrite: (path) => path.replace(/^\/api/, "") } },
  },
});
