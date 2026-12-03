import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? 4310);
serve({ fetch: createApp({ version: "0.0.0" }).fetch, port }, () => {
  console.log(`groma server listening on http://localhost:${port}`);
});
