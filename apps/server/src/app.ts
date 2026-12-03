import { Hono } from "hono";

/** HTTP API. Handlers stay thin: parse, delegate to packages, respond. */
export function createApp(info: { readonly version: string }) {
  const app = new Hono();
  app.get("/health", (c) => c.json({ status: "ok", version: info.version }));
  return app;
}
