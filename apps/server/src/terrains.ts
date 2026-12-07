/**
 * Terrain reference layers (ADR-0021): list them, add one the editor read from a DTM file,
 * retire one, and mesh one for the 3D view. Adding and retiring need an identified person and
 * a database that may be written; neither changes the city model.
 */
import type { GroundReading, NewTerrain, TerrainLayer } from "@epsq/db";
import { checkedGrid, encodeMeshBatch, type MeshBatch, type Vec3 } from "@epsq/geometry";
import type { Context, Hono } from "hono";

/** What the terrain routes need from the database; injected so they are testable without one. */
export interface TerrainStore {
  list(): Promise<TerrainLayer[]>;
  add(terrain: NewTerrain): Promise<TerrainLayer>;
  /** False when there is no such layer not retired yet. */
  retire(id: string, person: string): Promise<boolean>;
  /**
   * At most `side` points along the layer's longer side, or with `near` (EPSG:4978) along the
   * square of cells within `radius` metres of it; undefined when there is no such layer.
   */
  mesh(
    id: string,
    side: number,
    near?: { readonly point: Vec3; readonly radius: number },
  ): Promise<MeshBatch | undefined>;
  /** Whether PostGIS knows this EPSG code. */
  knownSrid(srid: number): Promise<boolean>;
  /** Points from EPSG:`srid` to EPSG:4978. */
  toEcef(points: readonly Vec3[], srid: number): Promise<Vec3[]>;
  /** The database CRS's EPSG code: a grid's CRS when its file names none. */
  readonly databaseSrid: number;
  /** The ground along an outline or at a point (database CRS), from the layer covering it. */
  ground(points: readonly (readonly [number, number])[]): Promise<GroundReading | undefined>;
}

/** Most points an outline sent for its ground may have. */
const MAX_OUTLINE = 1000;

/** Points along a mesh's longer side the view may ask for. */
const MAX_SIDE = 2000;
const DEFAULT_SIDE = 400;
/** Widest detail the view may ask for near the camera, in metres from it. */
const MAX_RADIUS = 5000;

/** What the editor sends with the heights, in the form field `layer` as JSON. */
interface LayerFields {
  readonly name: string;
  readonly srid: number;
  readonly verticalSrid: number | null;
  readonly west: number;
  readonly north: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly columns: number;
  readonly rows: number;
  readonly file: { readonly name: string; readonly sha256: string };
  readonly capturedAt?: string;
}

export function routeTerrains(
  app: Hono,
  store: TerrainStore,
  identify: (headers: Headers) => string | undefined,
  readOnly: string | undefined,
) {
  /** The person who may write, or the answer saying why nobody may. */
  const writer = (c: Context) => {
    if (readOnly !== undefined) {
      return { refused: c.json({ error: `This database is open read-only: ${readOnly}.` }, 403) };
    }
    const person = identify(c.req.raw.headers);
    return person === undefined
      ? {
          refused: c.json(
            { error: "Sign in to edit: this request does not identify a person." },
            401,
          ),
        }
      : { person };
  };

  app.get("/terrains", async (c) => c.json(await store.list()));

  // Where a grid read in the editor falls, before it is stored: its outline Earth-centred, at
  // `height`, in `srid` or else the database's CRS (answered, to say which was used).
  app.post("/terrains/outline", async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const {
      srid = store.databaseSrid,
      west,
      north,
      east,
      south,
      height,
    } = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
    const values = [srid, west, north, east, south, height];
    if (
      !values.every((v) => typeof v === "number" && Number.isFinite(v)) ||
      !Number.isInteger(srid)
    ) {
      return c.json(
        {
          error:
            "Send `west`, `north`, `east`, `south` and `height`, and `srid` if not the database's.",
        },
        400,
      );
    }
    const [s, w, n, e, so, h] = values as number[];
    if (!(await store.knownSrid(s as number))) {
      return c.json({ error: `EPSG:${s} is not a CRS the database knows.` }, 422);
    }
    const corners: Vec3[] = [
      [w as number, n as number, h as number],
      [e as number, n as number, h as number],
      [e as number, so as number, h as number],
      [w as number, so as number, h as number],
    ];
    return c.json({ srid: s, corners: await store.toEcef(corners, s as number) });
  });

  // The ground a feature drawn here stands on: the lowest and highest terrain heights along its
  // outline (or at its point), in the database CRS, from the most recent layer covering it all;
  // null where none does.
  app.post("/terrains/ground", async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const points =
      typeof body === "object" && body !== null && "points" in body ? body.points : undefined;
    const valid =
      Array.isArray(points) &&
      points.length >= 1 &&
      points.length <= MAX_OUTLINE &&
      points.every(
        (p) =>
          Array.isArray(p) &&
          p.length >= 2 &&
          Number.isFinite(p[0]) &&
          Number.isFinite(p[1]) &&
          typeof p[0] === "number" &&
          typeof p[1] === "number",
      );
    if (!valid) {
      return c.json(
        {
          error: `Send \`points\`: 1 to ${MAX_OUTLINE} [x, y] pairs in the database CRS, an outline or one point.`,
        },
        400,
      );
    }
    const outline = (points as number[][]).map((p): [number, number] => [
      p[0] as number,
      p[1] as number,
    ]);
    return c.json((await store.ground(outline)) ?? null);
  });

  app.post("/terrains", async (c) => {
    const { person, refused } = writer(c);
    if (person === undefined) return refused;
    const form = await c.req.formData().catch(() => undefined);
    const file = form?.get("heights");
    let fields: unknown;
    try {
      fields = JSON.parse(String(form?.get("layer") ?? ""));
    } catch {
      fields = undefined;
    }
    const layer = parseLayer(fields);
    if (!(file instanceof File) || layer === undefined) {
      return c.json(
        {
          error:
            "Send the heights as the form field `heights` (32-bit floats, little-endian) and what they are as JSON in `layer`.",
        },
        400,
      );
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length !== 4 * layer.columns * layer.rows) {
      return c.json(
        {
          error: `${layer.columns} × ${layer.rows} cells need ${4 * layer.columns * layer.rows} bytes of heights.`,
        },
        400,
      );
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const heights = new Float32Array(layer.columns * layer.rows);
    for (let i = 0; i < heights.length; i++) heights[i] = view.getFloat32(i * 4, true);
    const { west, north, cellWidth, cellHeight, columns, rows } = layer;
    const grid = checkedGrid({ west, north, cellWidth, cellHeight, columns, rows, heights });
    if (!grid.ok) return c.json({ error: grid.problem }, 422);
    // Only the horizontal CRS is checked: PostGIS registers no vertical datums, and heights
    // are stored as the file gives them, with their datum recorded, not transformed.
    if (!(await store.knownSrid(layer.srid))) {
      return c.json({ error: `EPSG:${layer.srid} is not a CRS the database knows.` }, 422);
    }
    const added = await store.add({
      name: layer.name,
      grid: { ...grid.grid, srid: layer.srid },
      verticalSrid: layer.verticalSrid ?? undefined,
      source: {
        title: layer.file.name,
        checksum: `sha256:${layer.file.sha256}`,
        crs: `EPSG:${layer.srid}`,
        ...(layer.capturedAt === undefined ? {} : { capturedAt: layer.capturedAt }),
      },
      person,
    });
    return c.json(added);
  });

  app.post("/terrains/:id/retire", async (c) => {
    const { person, refused } = writer(c);
    if (person === undefined) return refused;
    const id = c.req.param("id");
    return isLayerId(id) && (await store.retire(id, person))
      ? c.json({ retired: true })
      : c.json({ error: "No terrain layer with this id is shown." }, 404);
  });

  app.get("/terrains/:id/mesh", async (c) => {
    const side = Number(c.req.query("side") ?? DEFAULT_SIDE);
    if (!Number.isInteger(side) || side < 2 || side > MAX_SIDE) {
      return c.json({ error: `\`side\` is a whole number from 2 to ${MAX_SIDE}.` }, 400);
    }
    const near = c.req.query("near");
    const at = near?.split(",").map(Number) ?? [];
    const [x = Number.NaN, y = Number.NaN, z = Number.NaN] = at;
    const radius = Number(c.req.query("radius"));
    const valid =
      at.length === 3 &&
      [x, y, z, radius].every(Number.isFinite) &&
      radius > 0 &&
      radius <= MAX_RADIUS;
    if (near !== undefined && !valid) {
      return c.json(
        {
          error: `\`near\` is x,y,z in EPSG:4978, with \`radius\` in metres up to ${MAX_RADIUS}.`,
        },
        400,
      );
    }
    const id = c.req.param("id");
    const around = near === undefined ? undefined : { point: [x, y, z] as const, radius };
    const mesh = isLayerId(id) ? await store.mesh(id, side, around) : undefined;
    return mesh === undefined
      ? c.json({ error: "No terrain layer with this id is shown." }, 404)
      : c.body(encodeMeshBatch(mesh), 200, { "content-type": "application/octet-stream" });
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The `layer` field when every part of it is there and of its type. */
function parseLayer(value: unknown): LayerFields | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Record<string, unknown>;
  const numbers = ["srid", "west", "north", "cellWidth", "cellHeight", "columns", "rows"];
  if (!numbers.every((k) => typeof v[k] === "number" && Number.isFinite(v[k]))) return undefined;
  if (!Number.isInteger(v.srid) || !Number.isInteger(v.columns) || !Number.isInteger(v.rows)) {
    return undefined;
  }
  if (typeof v.name !== "string" || v.name.trim() === "") return undefined;
  if (
    v.verticalSrid !== null &&
    !(Number.isInteger(v.verticalSrid) && (v.verticalSrid as number) > 0)
  ) {
    return undefined;
  }
  const file = v.file as Record<string, unknown> | undefined;
  if (typeof file?.name !== "string" || typeof file.sha256 !== "string") return undefined;
  if (!/^[0-9a-f]{64}$/.test(file.sha256)) return undefined;
  if (
    v.capturedAt !== undefined &&
    (typeof v.capturedAt !== "string" || Number.isNaN(Date.parse(v.capturedAt)))
  ) {
    return undefined;
  }
  return { ...(v as unknown as LayerFields), name: v.name.trim() };
}

/** Whether `id` can name a layer: anything else is answered 404 without asking the database. */
const isLayerId = (id: string) => UUID.test(id);
