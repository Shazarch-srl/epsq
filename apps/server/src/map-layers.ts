/**
 * Map layers and facade images (ADR-0022), and heights side by side at a point (ADR-0021).
 * Adding, changing and retiring references requires an identified person and write access.
 * These actions leave the city model unchanged.
 */

import type { Source } from "@epsq/core";
import type {
  FacadeImage,
  FacadePoint,
  HeightsHere,
  MapLayer,
  MapLayerData,
  MapLayerDisplay,
  NewFacadeImage,
  NewMapFeature,
  NewMapLayer,
  PlacedMapFeature,
} from "@epsq/db";
import type { Vec3 } from "@epsq/geometry";
import type { Context, Hono } from "hono";
import { type WriteGuard, writer } from "./http.ts";

/** What the routes need from the database; injected so they are testable without one. */
export interface MapLayerStore {
  list(): Promise<MapLayer[]>;
  /** Rejects when the database refuses the layer's features. */
  add(layer: NewMapLayer): Promise<MapLayer>;
  display(id: string, display: Partial<MapLayerDisplay>): Promise<MapLayer | undefined>;
  retire(id: string, person: string): Promise<boolean>;
  /** Features near an Earth-centred point, draped on the terrain layer `terrain` if given. */
  featuresNear(
    id: string,
    near: Vec3,
    radius: number,
    terrain: string | undefined,
  ): Promise<{ features: PlacedMapFeature[]; more: boolean } | undefined>;
  properties(id: string, index: number): Promise<Record<string, unknown> | undefined>;
  knownSrid(srid: number): Promise<boolean>;
  /** Earth-centred points into EPSG:`srid`. */
  fromEcef(points: readonly Vec3[], srid: number): Promise<Vec3[]>;
  heights(point: Vec3): Promise<HeightsHere>;
  facadeImages(surface: string | undefined): Promise<FacadeImage[]>;
  addFacadeImage(image: NewFacadeImage): Promise<FacadeImage>;
  facadeImage(id: string): Promise<{ mediaType: string; bytes: Uint8Array } | undefined>;
  setFacadePoints(id: string, points: readonly FacadePoint[]): Promise<FacadeImage | undefined>;
  retireFacadeImage(id: string, person: string): Promise<boolean>;
}

/** Most features a vector file may bring; a city's plots fit, a country's do not. */
export const MAX_FEATURES = 200_000;
const MAX_RADIUS = 5000;
/** Most lattice points the editor may send to place imagery. */
const MAX_LATTICE = 2500;
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
const MEDIA_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export function routeMapLayers(app: Hono, store: MapLayerStore, guard: WriteGuard) {
  const noLayer = (c: Context) => c.json({ error: "No map layer with this id is shown." }, 404);
  const noImage = (c: Context) => c.json({ error: "No facade image with this id is shown." }, 404);

  app.get("/map-layers", async (c) => c.json(await store.list()));

  app.post("/map-layers", async (c) => {
    const { person, refused } = writer(c, guard);
    if (person === undefined) return refused;
    const body: unknown = await c.req.json().catch(() => undefined);
    const parsed = parseNewLayer(body);
    if (typeof parsed === "string") return c.json({ error: parsed }, 400);
    if (parsed.kind === "vector" && !(await store.knownSrid(parsed.srid))) {
      return c.json({ error: `EPSG:${parsed.srid} is not a CRS the database knows.` }, 422);
    }
    try {
      return c.json(await store.add({ ...parsed, person }));
    } catch (error) {
      // PostGIS refused a geometry: the file says something it cannot read.
      const message = error instanceof Error ? error.message : String(error);
      return c.json({ error: `The file's geometries cannot be stored: ${message}.` }, 422);
    }
  });

  app.patch("/map-layers/:id", async (c) => {
    const { person, refused } = writer(c, guard);
    if (person === undefined) return refused;
    const body: unknown = await c.req.json().catch(() => undefined);
    const display = parseDisplay(body);
    if (display === undefined) {
      return c.json(
        {
          error:
            "Send any of `draped` (true or false), `height` (m), `opacity` (over 0, up to 1) and `position` (a whole number).",
        },
        400,
      );
    }
    const id = c.req.param("id");
    const changed = isId(id) ? await store.display(id, display) : undefined;
    return changed === undefined ? noLayer(c) : c.json(changed);
  });

  app.post("/map-layers/:id/retire", async (c) => {
    const { person, refused } = writer(c, guard);
    if (person === undefined) return refused;
    const id = c.req.param("id");
    return isId(id) && (await store.retire(id, person)) ? c.json({ retired: true }) : noLayer(c);
  });

  // A vector layer's features within `radius` m of `near` (EPSG:4978), Earth-centred, draped
  // on the terrain layer `terrain` when the layer is draped.
  app.get("/map-layers/:id/features", async (c) => {
    const at = (c.req.query("near") ?? "").split(",").map(Number);
    const radius = Number(c.req.query("radius"));
    const terrain = c.req.query("terrain");
    const [x = Number.NaN, y = Number.NaN, z = Number.NaN] = at;
    if (
      at.length !== 3 ||
      ![x, y, z, radius].every(Number.isFinite) ||
      radius <= 0 ||
      radius > MAX_RADIUS ||
      (terrain !== undefined && !isId(terrain))
    ) {
      return c.json(
        {
          error: `Send \`near\` as x,y,z in EPSG:4978, \`radius\` in metres up to ${MAX_RADIUS}, and the shown \`terrain\` layer's id if any.`,
        },
        400,
      );
    }
    const id = c.req.param("id");
    const found = isId(id) ? await store.featuresNear(id, [x, y, z], radius, terrain) : undefined;
    return found === undefined ? noLayer(c) : c.json(found);
  });

  app.get("/map-layers/:id/features/:index", async (c) => {
    const id = c.req.param("id");
    const index = Number(c.req.param("index"));
    const properties =
      isId(id) && Number.isInteger(index) && index >= 0
        ? await store.properties(id, index)
        : undefined;
    return properties === undefined
      ? c.json({ error: "No feature with this index in a shown layer." }, 404)
      : c.json(properties);
  });

  // Earth-centred points in a service's CRS: the editor lays imagery by interpolating them.
  app.post("/map-layers/lattice", async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const { srid, points } = (typeof body === "object" && body !== null ? body : {}) as Record<
      string,
      unknown
    >;
    if (
      !Number.isInteger(srid) ||
      !Array.isArray(points) ||
      points.length > MAX_LATTICE ||
      !points.every(isVec3)
    ) {
      return c.json(
        { error: `Send \`srid\` and up to ${MAX_LATTICE} \`points\` as [x, y, z] in EPSG:4978.` },
        400,
      );
    }
    if (!(await store.knownSrid(srid as number))) {
      return c.json({ error: `EPSG:${srid} is not a CRS the database knows.` }, 422);
    }
    return c.json({ points: await store.fromEcef(points as Vec3[], srid as number) });
  });

  // Heights at a point side by side: the model's, the terrains' and the references'.
  app.post("/heights", async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const point = typeof body === "object" && body !== null && "point" in body ? body.point : [];
    if (!isVec3(point)) {
      return c.json({ error: "Send `point` as [x, y, z] in EPSG:4978." }, 400);
    }
    return c.json(await store.heights(point));
  });

  app.get("/facade-images", async (c) => {
    const surface = c.req.query("surface");
    return c.json(await store.facadeImages(surface === "" ? undefined : surface));
  });

  app.get("/facade-images/:id/image", async (c) => {
    const id = c.req.param("id");
    const image = isId(id) ? await store.facadeImage(id) : undefined;
    if (image === undefined) return noImage(c);
    // An image never changes once stored.
    return c.body(new Uint8Array(image.bytes), 200, {
      "content-type": image.mediaType,
      "cache-control": "private, max-age=31536000, immutable",
    });
  });

  app.post("/facade-images", async (c) => {
    const { person, refused } = writer(c, guard);
    if (person === undefined) return refused;
    const form = await c.req.formData().catch(() => undefined);
    const file = form?.get("image");
    let fields: unknown;
    try {
      fields = JSON.parse(String(form?.get("facade") ?? ""));
    } catch {
      fields = undefined;
    }
    const parsed = parseFacade(fields);
    if (!(file instanceof File) || typeof parsed === "string") {
      return c.json(
        {
          error:
            typeof parsed === "string"
              ? parsed
              : "Send the image as the form field `image` and what it is as JSON in `facade`.",
        },
        400,
      );
    }
    if (!MEDIA_TYPES.has(file.type) || file.size > MAX_IMAGE_BYTES) {
      return c.json({ error: "Send a JPEG, PNG or WebP image of up to 40 MB." }, 422);
    }
    const { rectifiedFrom, ...facade } = parsed;
    // A rectified copy derives from the photo laid on the same surface (ADR-0025).
    const photo =
      rectifiedFrom === undefined
        ? undefined
        : (await store.facadeImages(facade.surface)).find((i) => i.id === rectifiedFrom);
    if (rectifiedFrom !== undefined && photo === undefined) {
      return c.json({ error: "The photo it was rectified from is not laid on this surface." }, 422);
    }
    const added = await store.addFacadeImage({
      ...facade,
      ...(photo === undefined
        ? {}
        : {
            source: { ...facade.source, ...derivedFrom(photo) },
          }),
      mediaType: file.type,
      image: new Uint8Array(await file.arrayBuffer()),
      person,
    });
    return c.json(added);
  });

  app.put("/facade-images/:id/points", async (c) => {
    const { person, refused } = writer(c, guard);
    if (person === undefined) return refused;
    const body: unknown = await c.req.json().catch(() => undefined);
    const points = parsePoints(
      typeof body === "object" && body !== null && "points" in body ? body.points : undefined,
    );
    if (points === undefined) return c.json({ error: POINTS_ERROR }, 400);
    const id = c.req.param("id");
    const changed = isId(id) ? await store.setFacadePoints(id, points) : undefined;
    return changed === undefined ? noImage(c) : c.json(changed);
  });

  app.post("/facade-images/:id/retire", async (c) => {
    const { person, refused } = writer(c, guard);
    if (person === undefined) return refused;
    const id = c.req.param("id");
    return isId(id) && (await store.retireFacadeImage(id, person))
      ? c.json({ retired: true })
      : noImage(c);
  });
}

/** What the source of a photo's straightened copy says of the photo (ADR-0025). */
export const derivedFrom = (photo: FacadeImage) => ({
  kind: "derived" as const,
  uri: `epsq:facade_image:${photo.id}`,
  ...(photo.source.capturedAt === undefined ? {} : { capturedAt: photo.source.capturedAt }),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Whether `id` can name a layer or image: anything else is answered 404 at once. */
const isId = (id: string) => UUID.test(id);

const isVec3 = (p: unknown): p is Vec3 =>
  Array.isArray(p) && p.length === 3 && p.every((v) => typeof v === "number" && Number.isFinite(v));

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);

/** A file's name and SHA-256, as the editor computed it. */
function fileOf(v: unknown): { name: string; sha256: string } | undefined {
  if (!isRecord(v)) return undefined;
  const name = text(v.name);
  return name !== undefined && typeof v.sha256 === "string" && /^[0-9a-f]{64}$/.test(v.sha256)
    ? { name, sha256: v.sha256 }
    : undefined;
}

/** A layer to add as the editor sends it, or why it cannot be. */
function parseNewLayer(body: unknown): MapLayerData | string {
  if (!isRecord(body)) return "Send the layer as JSON.";
  const name = text(body.name);
  if (name === undefined) return "Name the layer.";
  const display = body.display === undefined ? {} : parseDisplay(body.display);
  if (display === undefined) return "The display settings are not as expected.";
  const license = text(body.license);
  if (body.kind === "wms" || body.kind === "wmts" || body.kind === "xyz") {
    const service = body.service;
    const url = isRecord(service) ? text(service.url) : undefined;
    if (!isRecord(service) || url === undefined || !/^https?:\/\//i.test(url)) {
      return "Send the service's `url` (http or https) and its parameters in `service`.";
    }
    // The service is the source: linked, not copied (ADR-0022).
    const source: Omit<Source, "id" | "kind"> = {
      title: text(body.title) ?? name,
      uri: url,
      ...(license === undefined ? {} : { license }),
      ...(Number.isInteger(service.srid) ? { crs: `EPSG:${service.srid}` } : {}),
    };
    return { kind: body.kind, name, service, source, display };
  }
  if (body.kind !== "vector") return "`kind` is wms, wmts, xyz or vector.";
  const file = fileOf(body.file);
  const { srid, features } = body;
  if (file === undefined) return "Send the file's `name` and `sha256` in `file`.";
  if (!Number.isInteger(srid) || (srid as number) <= 0) return "Send the file's CRS as `srid`.";
  if (
    !Array.isArray(features) ||
    features.length === 0 ||
    features.length > MAX_FEATURES ||
    !features.every((f) => isRecord(f) && isRecord(f.geometry) && isRecord(f.properties))
  ) {
    return `Send 1 to ${MAX_FEATURES} \`features\`, each a GeoJSON \`geometry\` and its \`properties\`.`;
  }
  return {
    kind: "vector",
    name,
    srid: srid as number,
    features: features as NewMapFeature[],
    source: {
      title: file.name,
      checksum: `sha256:${file.sha256}`,
      crs: `EPSG:${srid}`,
      ...(license === undefined ? {} : { license }),
    },
    display,
  };
}

/** Display settings, each optional; undefined when one is not of its type. */
function parseDisplay(body: unknown): Partial<MapLayerDisplay> | undefined {
  if (!isRecord(body)) return undefined;
  const { draped, height, opacity, position } = body;
  const ok =
    (draped === undefined || typeof draped === "boolean") &&
    (height === undefined || (typeof height === "number" && Number.isFinite(height))) &&
    (opacity === undefined || (typeof opacity === "number" && opacity > 0 && opacity <= 1)) &&
    (position === undefined || Number.isInteger(position));
  if (!ok) return undefined;
  return {
    ...(draped === undefined ? {} : { draped: draped as boolean }),
    ...(height === undefined ? {} : { height: height as number }),
    ...(opacity === undefined ? {} : { opacity: opacity as number }),
    ...(position === undefined ? {} : { position: position as number }),
  };
}

const POINTS_ERROR =
  "Send 2 to 50 `points`, each `image` as [column, row] in pixels and `at` as [x, y, z] in EPSG:4978.";

function parsePoints(v: unknown): FacadePoint[] | undefined {
  if (!Array.isArray(v) || v.length < 2 || v.length > 50) return undefined;
  const points = v.map((p): FacadePoint | undefined => {
    if (!isRecord(p) || !isVec3(p.at) || !Array.isArray(p.image) || p.image.length !== 2) {
      return undefined;
    }
    const [column, row] = p.image as unknown[];
    return typeof column === "number" &&
      typeof row === "number" &&
      [column, row].every(Number.isFinite)
      ? { image: [column, row], at: p.at }
      : undefined;
  });
  return points.every((p) => p !== undefined) ? (points as FacadePoint[]) : undefined;
}

/**
 * What the editor sends with a facade image, or why it cannot be stored: with `rectifiedFrom`,
 * the id of the photo it is a rectified copy of.
 */
function parseFacade(
  v: unknown,
): (Omit<NewFacadeImage, "mediaType" | "image" | "person"> & { rectifiedFrom?: string }) | string {
  if (!isRecord(v)) return "Send what the image is as JSON in `facade`.";
  const name = text(v.name);
  const surface = text(v.surface);
  const file = fileOf(v.file);
  const points = parsePoints(v.points);
  const { width, height } = v;
  if (name === undefined || surface === undefined || file === undefined) {
    return "Send the image's `name`, the `surface` it lies on and its `file` (name and sha256).";
  }
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    (width as number) <= 0 ||
    (height as number) <= 0
  ) {
    return "Send the image's `width` and `height` in pixels.";
  }
  if (points === undefined) return POINTS_ERROR;
  const rectifiedFrom = text(v.rectifiedFrom);
  if (rectifiedFrom !== undefined && !isId(rectifiedFrom)) {
    return "Send `rectifiedFrom` as the id of the photo the image is rectified from.";
  }
  const capturedAt = text(v.capturedAt);
  // A photo of the facade is a survey of it: taken on a date, by someone, of what stands.
  return {
    name,
    surface,
    width: width as number,
    height: height as number,
    points,
    ...(rectifiedFrom === undefined ? {} : { rectifiedFrom }),
    source: {
      kind: "survey",
      title: file.name,
      checksum: `sha256:${file.sha256}`,
      ...(capturedAt === undefined || Number.isNaN(Date.parse(capturedAt)) ? {} : { capturedAt }),
    },
  };
}
