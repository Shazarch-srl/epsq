import { randomUUID } from "node:crypto";
import {
  bboxAround,
  countByClass,
  getFeature,
  listFeatures,
  loadRegistry,
  readMeshes,
  selectFeatures,
  transformPoints,
} from "@groma/db";
import { serve } from "@hono/node-server";
import pg from "pg";
import { createApp, type ReadStore } from "./app.ts";
import { createEditing } from "./editing.ts";
import { poolTransact } from "./transaction.ts";

// Connection settings come from the standard PG* environment variables (see compose files).
const pool = new pg.Pool();
const registry = await loadRegistry(pool);
console.log(`registry: ${registry.classes.size} classes, ${registry.types.size} data types`);

const store: ReadStore = {
  registry,
  countByClass: () => countByClass(pool),
  listFeatures: (query) => listFeatures(pool, query),
  selectFeatures: (query) => selectFeatures(pool, query),
  getFeature: (id) => getFeature(pool, registry, id),
  meshes: (bbox, limit) => readMeshes(pool, bbox, limit),
  bboxAround: (ecef, radius) => bboxAround(pool, ecef, radius),
  transform: (points, direction) => transformPoints(pool, points, direction),
};
const tilesDir = process.env.GROMA_TILES_DIR || undefined;

const editing = createEditing({
  registry,
  transact: poolTransact(pool),
  newId: randomUUID,
  now: () => new Date(),
});

// ADR-0011: a trusted proxy header in production; a fixed person only in development.
const authHeader = process.env.GROMA_AUTH_HEADER || undefined;
const devPerson = process.env.GROMA_DEV_PERSON || undefined;
const identify = (headers: Headers) =>
  authHeader === undefined ? devPerson : headers.get(authHeader)?.trim() || undefined;
console.log(
  authHeader !== undefined
    ? `people identified by the ${authHeader} header`
    : devPerson !== undefined
      ? `development: every request is made by ${devPerson}`
      : "no person is identified: the API is read-only",
);

const port = Number(process.env.PORT ?? 4310);
serve(
  {
    fetch: createApp({
      version: "0.0.0",
      store,
      editing,
      identify,
      ...(tilesDir === undefined ? {} : { tilesDir }),
    }).fetch,
    port,
  },
  () => {
    console.log(`groma server listening on http://localhost:${port}`);
  },
);
