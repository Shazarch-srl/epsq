import type { ClassCount, FeatureDetail, FeatureSummary } from "@groma/core";
import { encodeMeshBatch, type MeshBatch } from "@groma/geometry";
import type { Registry } from "@groma/schema";
import { Hono } from "hono";

/** What the API needs from the database; injected so routes are testable without one. */
export interface ReadStore {
  readonly registry: Registry;
  countByClass(): Promise<ClassCount[]>;
  listFeatures(query: {
    className: string;
    limit: number;
    offset: number;
  }): Promise<FeatureSummary[]>;
  getFeature(id: number): Promise<FeatureDetail | undefined>;
  /** Meshes of top-level features meeting `bbox` (database CRS). */
  meshes(bbox: readonly [number, number, number, number], limit: number): Promise<MeshBatch>;
}

const MAX_PAGE = 200;
const MAX_MESH_FEATURES = 10_000;

/** HTTP API. Handlers stay thin: parse, delegate, respond. */
export function createApp(deps: { readonly version: string; readonly store?: ReadStore }) {
  const app = new Hono();
  app.get("/health", (c) =>
    c.json({ status: "ok", version: deps.version, database: deps.store !== undefined }),
  );

  const store = deps.store;
  if (store === undefined) return app;

  app.get("/registry/classes", (c) =>
    c.json(
      [...store.registry.classes.values()].map((def) => ({
        name: def.name,
        description: def.description,
        isAbstract: def.isAbstract,
        isTopLevel: def.isTopLevel,
        superclass: def.superclass,
      })),
    ),
  );

  app.get("/features/counts", async (c) => c.json(await store.countByClass()));

  app.get("/features", async (c) => {
    const className = c.req.query("class");
    if (className === undefined || !store.registry.classes.has(className)) {
      return c.json({ error: "Query parameter `class` must be a registered class name." }, 400);
    }
    const limit = clamp(Number(c.req.query("limit") ?? 50), 1, MAX_PAGE);
    const offset = Math.max(0, Number(c.req.query("offset") ?? 0) || 0);
    return c.json(await store.listFeatures({ className, limit, offset }));
  });

  app.get("/features/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: "Invalid feature id." }, 400);
    const feature = await store.getFeature(id);
    return feature === undefined ? c.json({ error: "Feature not found." }, 404) : c.json(feature);
  });

  app.get("/meshes", async (c) => {
    const bbox = (c.req.query("bbox") ?? "").split(",").map(Number);
    const [minX, minY, maxX, maxY] = bbox;
    if (
      bbox.length !== 4 ||
      !bbox.every(Number.isFinite) ||
      minX === undefined ||
      minY === undefined ||
      maxX === undefined ||
      maxY === undefined ||
      minX >= maxX ||
      minY >= maxY
    ) {
      return c.json({ error: "Query parameter `bbox` must be minX,minY,maxX,maxY." }, 400);
    }
    const limit = clamp(Number(c.req.query("limit") ?? 1000), 1, MAX_MESH_FEATURES);
    const bytes = encodeMeshBatch(await store.meshes([minX, minY, maxX, maxY], limit));
    return c.body(bytes, 200, { "content-type": "application/octet-stream" });
  });

  return app;
}

const clamp = (value: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, Math.trunc(value))) : min;
