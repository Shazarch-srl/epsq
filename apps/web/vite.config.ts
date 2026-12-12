import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In Docker the API runs in the `server` container; on the host it listens on this computer.
const apiUrl = process.env.EPSQ_API_URL ?? "http://127.0.0.1:4310";

// EPSq Desktop shows the sources on its own origins (apps/desktop/scripts/dev.ts): the page
// cannot tell the port live reload listens on from its address.
const desktopPort = process.env.EPSQ_DESKTOP_VITE_PORT;
const server =
  desktopPort === undefined
    ? { port: 4300 }
    : {
        host: "127.0.0.1",
        port: Number(desktopPort),
        strictPort: true,
        hmr: { protocol: "ws", host: "127.0.0.1", clientPort: Number(desktopPort) },
      };

export default defineConfig({
  plugins: [react()],
  build: {
    license: { fileName: "third-party-licenses.txt" },
    // The editor, and EPSq Desktop's start screen (ADR-0030).
    rollupOptions: { input: { main: "index.html", start: "start.html" } },
  },
  server: {
    ...server,
    // As EPSq Desktop does: the editor calls /api/... and the prefix is stripped.
    proxy: { "/api": { target: apiUrl, rewrite: (path) => path.replace(/^\/api/, "") } },
  },
});
