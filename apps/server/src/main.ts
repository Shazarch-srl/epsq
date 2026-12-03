import {
  bboxAround,
  countByClass,
  getFeature,
  listFeatures,
  loadRegistry,
  readMeshes,
} from "@groma/db";
import { serve } from "@hono/node-server";
import pg from "pg";
import { createApp, type ReadStore } from "./app.ts";

// Connection settings come from the standard PG* environment variables (see compose files).
const pool = new pg.Pool();
const registry = await loadRegistry(pool);
console.log(`registry: ${registry.classes.size} classes, ${registry.types.size} data types`);

const store: ReadStore = {
  registry,
  countByClass: () => countByClass(pool),
  listFeatures: (query) => listFeatures(pool, query),
  getFeature: (id) => getFeature(pool, registry, id),
  meshes: (bbox, limit) => readMeshes(pool, bbox, limit),
  bboxAround: (ecef, radius) => bboxAround(pool, ecef, radius),
};
const tilesDir = process.env.GROMA_TILES_DIR || undefined;

const port = Number(process.env.PORT ?? 4310);
serve(
  {
    fetch: createApp({ version: "0.0.0", store, ...(tilesDir === undefined ? {} : { tilesDir }) })
      .fetch,
    port,
  },
  () => {
    console.log(`groma server listening on http://localhost:${port}`);
  },
);
