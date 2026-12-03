import type { ClassCount, FeatureDetail, FeatureSummary } from "@groma/core";
import { encodeMeshBatch, type MeshBatch, type Vec3 } from "@groma/geometry";
import type { Registry } from "@groma/schema";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";

type BBox = readonly [number, number, number, number];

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
  meshes(bbox: BBox, limit: number): Promise<MeshBatch>;
  /** The square of half-side `radius` around an Earth-centred point, in the database CRS. */
  bboxAround(ecef: Vec3, radius: number): Promise<BBox>;
}

const MAX_PAGE = 200;
const MAX_MESH_FEATURES = 10_000;
const MAX_RADIUS = 5_000;

/** HTTP API. Handlers stay thin: parse, delegate, respond. */
export function createApp(deps: {
  readonly version: string;
  readonly store?: ReadStore;
  /** Directory of a 3D Tiles tileset shown as context (ADR-0009); served under /tiles. */
  readonly tilesDir?: string;
}) {
  const app = new Hono();
  app.get("/health", (c) =>
    c.json({ status: "ok", version: deps.version, database: deps.store !== undefined }),
  );

  const tilesDir = deps.tilesDir;
  if (tilesDir !== undefined) {
    app.use(
      "/tiles/*",
      serveStatic({ root: tilesDir, rewriteRequestPath: (path) => path.replace(/^\/tiles/, "") }),
    );
  }
  app.get("/tiles/*", (c) =>
    c.json(
      {
        error:
          tilesDir === undefined
            ? "No context tiles are configured (GROMA_TILES_DIR)."
            : "Tile not found.",
      },
      404,
    ),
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
    const area = await meshArea(
      store,
      c.req.query("bbox"),
      c.req.query("near"),
      c.req.query("radius"),
    );
    if (area === undefined) {
      return c.json(
        {
          error:
            "Give either `bbox` (minX,minY,maxX,maxY in the database CRS) or `near` (x,y,z in EPSG:4978) with `radius` in metres.",
        },
        400,
      );
    }
    const limit = clamp(Number(c.req.query("limit") ?? 1000), 1, MAX_MESH_FEATURES);
    const bytes = encodeMeshBatch(await store.meshes(area, limit));
    return c.body(bytes, 200, { "content-type": "application/octet-stream" });
  });

  return app;
}

/** The requested area in the database CRS, or undefined when the query is malformed. */
async function meshArea(
  store: ReadStore,
  bbox: string | undefined,
  near: string | undefined,
  radius: string | undefined,
): Promise<BBox | undefined> {
  if (bbox !== undefined) {
    const [minX, minY, maxX, maxY, ...rest] = numbers(bbox);
    if (minX === undefined || minY === undefined || maxX === undefined || maxY === undefined) {
      return undefined;
    }
    if (rest.length > 0 || minX >= maxX || minY >= maxY) return undefined;
    return [minX, minY, maxX, maxY];
  }
  const [x, y, z, ...rest] = numbers(near ?? "");
  const r = Number(radius);
  if (x === undefined || y === undefined || z === undefined || rest.length > 0) return undefined;
  if (!Number.isFinite(r) || r <= 0 || r > MAX_RADIUS) return undefined;
  return store.bboxAround([x, y, z], r);
}

/** Comma-separated finite numbers; any other token makes the list empty. */
function numbers(text: string): number[] {
  const values = text.split(",").map((t) => (t.trim() === "" ? Number.NaN : Number(t)));
  return values.every(Number.isFinite) ? values : [];
}

const clamp = (value: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, Math.trunc(value))) : min;
