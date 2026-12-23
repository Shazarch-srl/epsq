/**
 * Map layers and facade images (ADR-0022): references kept in `epsq` beside the model, each
 * with its source and the person who added it. Imagery is linked from a service; vector
 * features are copied from a file; facade images are stored with their matched points.
 */
import type { Source } from "@epsq/core";
import { heightAt, type TerrainGrid, type Vec3 } from "@epsq/geometry";
import { findOrCreatePerson, insertSource } from "./ledger.ts";
import type { Queryable } from "./queryable.ts";
import { terrainsAt, transformBetween } from "./terrain.ts";

export type MapLayerKind = "wms" | "wmts" | "xyz" | "vector";

/** How a layer is drawn: the settings that may change after it is added. */
export interface MapLayerDisplay {
  /** On the terrain where one is shown under it; otherwise at `height`. */
  readonly draped: boolean;
  /** Metres, in the model's height system. */
  readonly height: number;
  readonly opacity: number;
  /** Drawing order: higher over lower. */
  readonly position: number;
}

export interface MapLayer extends MapLayerDisplay {
  readonly id: string;
  readonly kind: MapLayerKind;
  readonly name: string;
  readonly source: Source;
  /** A service's address and parameters, as the editor read them from its capabilities. */
  readonly service?: Readonly<Record<string, unknown>>;
  /** A vector layer's CRS and how many features it holds. */
  readonly srid?: number;
  readonly featureCount?: number;
  readonly addedBy: string;
  readonly addedAt: string;
}

/** A GeoJSON geometry and its attributes, as a vector file gives them. */
export interface NewMapFeature {
  readonly geometry: unknown;
  readonly properties: Readonly<Record<string, unknown>>;
}

/** A layer as the editor reads it from a service or a file. */
export type MapLayerData = {
  readonly name: string;
  readonly source: Omit<Source, "id" | "kind">;
  readonly display?: Partial<MapLayerDisplay>;
} & (
  | {
      readonly kind: "wms" | "wmts" | "xyz";
      readonly service: Readonly<Record<string, unknown>>;
    }
  | {
      readonly kind: "vector";
      readonly srid: number;
      readonly features: readonly NewMapFeature[];
    }
);

/** A layer to store, with the person adding it. */
export type NewMapLayer = MapLayerData & { readonly person: string };

/** Store a layer, its features and its source (kind `dataset`); answers the layer. */
export async function addMapLayer(db: Queryable, layer: NewMapLayer): Promise<MapLayer> {
  const person = await findOrCreatePerson(db, layer.person);
  const source = await insertSource(db, { ...layer.source, kind: "dataset" });
  const display = layer.display ?? {};
  // New layers go on top.
  const { rows } = await db.query<{ id: string }>(
    `insert into epsq.map_layer (kind, name, source_id, service, srid, draped, height, opacity,
       position, added_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8,
       coalesce($9, (select coalesce(max(position), -1) + 1 from epsq.map_layer
                      where retired_at is null)), $10)
     returning id::text`,
    [
      layer.kind,
      layer.name,
      source.id,
      layer.kind === "vector" ? null : layer.service,
      layer.kind === "vector" ? layer.srid : null,
      display.draped ?? true,
      display.height ?? 0,
      display.opacity ?? 1,
      display.position ?? null,
      person.id,
    ],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("the map layer was not stored");
  if (layer.kind === "vector") {
    await db.query(
      `insert into epsq.map_feature (layer_id, index, geometry, properties)
       select $1, n - 1, st_setsrid(st_geomfromgeojson(f -> 'geometry'), $2), f -> 'properties'
         from jsonb_array_elements($3::jsonb) with ordinality as e(f, n)`,
      [id, layer.srid, JSON.stringify(layer.features)],
    );
  }
  const [added] = await listMapLayers(db, id);
  if (added === undefined) throw new Error("the map layer just stored cannot be read");
  return added;
}

interface LayerRow {
  readonly id: string;
  readonly kind: MapLayerKind;
  readonly name: string;
  readonly service: Record<string, unknown> | null;
  readonly srid: number | null;
  readonly feature_count: number | null;
  readonly draped: boolean;
  readonly height: number;
  readonly opacity: number;
  readonly position: number;
  readonly added_by: string;
  readonly added_at: Date;
  readonly source: SourceJson;
}

interface SourceJson {
  readonly id: string;
  readonly kind: Source["kind"];
  readonly title: string;
  readonly uri: string | null;
  readonly license: string | null;
  readonly captured_at: string | null;
  readonly checksum: string | null;
}

const SOURCE_JSON = `json_build_object('id', s.id, 'kind', s.kind, 'title', s.title, 'uri', s.uri,
  'license', s.license, 'captured_at', s.captured_at, 'checksum', s.checksum)`;

const sourceOf = (s: SourceJson): Source => ({
  id: s.id,
  kind: s.kind,
  title: s.title,
  ...(s.uri === null ? {} : { uri: s.uri }),
  ...(s.license === null ? {} : { license: s.license }),
  ...(s.captured_at === null ? {} : { capturedAt: s.captured_at }),
  ...(s.checksum === null ? {} : { checksum: s.checksum }),
});

/** The layers not retired, bottom first; only `id`'s when given. */
export async function listMapLayers(db: Queryable, id?: string): Promise<MapLayer[]> {
  const { rows } = await db.query<LayerRow>(
    `select l.id::text, l.kind, l.name, l.service, l.srid, l.draped, l.height, l.opacity,
            l.position, a.name as added_by, l.added_at, ${SOURCE_JSON} as source,
            case when l.kind = 'vector' then
              (select count(*)::int from epsq.map_feature f where f.layer_id = l.id) end
              as feature_count
       from epsq.map_layer l
       join epsq.source s on s.id = l.source_id
       join epsq.agent a on a.id = l.added_by
      where l.retired_at is null and ($1::uuid is null or l.id = $1)
      order by l.position, l.added_at, l.id`,
    [id ?? null],
  );
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    name: r.name,
    source: sourceOf(r.source),
    ...(r.service === null ? {} : { service: r.service }),
    ...(r.srid === null ? {} : { srid: r.srid }),
    ...(r.feature_count === null ? {} : { featureCount: r.feature_count }),
    draped: r.draped,
    height: r.height,
    opacity: r.opacity,
    position: r.position,
    addedBy: r.added_by,
    addedAt: r.added_at.toISOString(),
  }));
}

/** Change how a layer is drawn; undefined when there is no such layer not retired. */
export async function setMapLayerDisplay(
  db: Queryable,
  id: string,
  display: Partial<MapLayerDisplay>,
): Promise<MapLayer | undefined> {
  const { rows } = await db.query(
    `update epsq.map_layer
        set draped = coalesce($2, draped), height = coalesce($3, height),
            opacity = coalesce($4, opacity), position = coalesce($5, position)
      where id = $1 and retired_at is null returning id`,
    [
      id,
      display.draped ?? null,
      display.height ?? null,
      display.opacity ?? null,
      display.position ?? null,
    ],
  );
  if (rows.length === 0) return undefined;
  return (await listMapLayers(db, id))[0];
}

/** Retire a layer: no longer shown, kept in the ledger. False if none. */
export async function retireMapLayer(db: Queryable, id: string, person: string): Promise<boolean> {
  const agent = await findOrCreatePerson(db, person);
  const { rows } = await db.query(
    `update epsq.map_layer set retired_by = $2, retired_at = now()
      where id = $1 and retired_at is null returning id`,
    [id, agent.id],
  );
  return rows.length === 1;
}

/** A vector feature placed in the view: its lines (rings closed) and points, Earth-centred. */
export interface PlacedMapFeature {
  readonly index: number;
  readonly lines: readonly (readonly Vec3[])[];
  /** Indices into lines for each polygon: the exterior followed by its holes. */
  readonly polygonRings: readonly (readonly number[])[];
  readonly points: readonly Vec3[];
  /** The lines' own vertices, without those added to follow the terrain: what snaps. */
  readonly vertices: readonly Vec3[];
}

/** The terrain a draped layer lies on: a layer's grid in its CRS. */
export type DrapeOn = TerrainGrid & { readonly srid: number };

/**
 * A vector layer's features within `radius` metres (in plan) of `near` (EPSG:4978), at most
 * `limit`, placed as the layer says: on `terrain` when draped and given, lines cut every 2 m
 * to follow it; otherwise at their own heights, or the layer's where they have none.
 * Undefined when there is no such vector layer.
 */
export async function mapFeaturesNear(
  db: Queryable,
  id: string,
  near: Vec3,
  radius: number,
  options: { readonly terrain?: DrapeOn; readonly limit: number },
): Promise<{ features: PlacedMapFeature[]; more: boolean } | undefined> {
  const [layer] = await listMapLayers(db, id);
  if (layer?.kind !== "vector" || layer.srid === undefined) return undefined;
  const terrain = layer.draped ? options.terrain : undefined;
  const { rows } = await db.query<{
    index: number;
    geometry: string;
    original: string | null;
    srid: number;
  }>(
    `with d as (select srid from citydb.database_srs),
          c as (select st_transform(st_setsrid(st_makepoint($2, $3, $4), 4978), d.srid) as c
                  from d),
          b as (select st_transform(st_expand(st_force2d(c.c), $5), $6::int) as b from c)
     select f.index, d.srid,
            st_asgeojson(case when $7 then st_segmentize(st_transform(f.geometry, d.srid), 2)
                              else st_transform(f.geometry, d.srid) end, 3) as geometry,
            case when $7 then st_asgeojson(st_transform(f.geometry, d.srid), 3) end as original
       from epsq.map_feature f, b, d
      where f.layer_id = $1 and f.geometry && b.b
      order by f.index
      limit $8`,
    [id, ...near, radius, layer.srid, terrain !== undefined, options.limit + 1],
  );
  const srid = rows[0]?.srid;
  if (srid === undefined) return { features: [], more: false };
  const kept = rows.slice(0, options.limit);
  const shapes = kept.map((row) => {
    const shape = shapeOf(JSON.parse(row.geometry));
    const vertices = row.original === null ? [] : shapeOf(JSON.parse(row.original)).lines.flat();
    return { index: row.index, ...shape, vertices };
  });
  // Every coordinate, in order: lines, points and (when lines were cut) vertices of each.
  const all = shapes.flatMap((s) => [...s.lines.flat(), ...s.points, ...s.vertices]);
  const heights =
    terrain === undefined
      ? all.map((p) => p[2] ?? layer.height)
      : await terrainHeights(db, terrain, all, srid, layer.height);
  const ecef = await transformBetween(
    db,
    all.map((p, i): Vec3 => [p[0] ?? 0, p[1] ?? 0, heights[i] ?? layer.height]),
    srid,
    4978,
  );
  let at = 0;
  const take = (n: number) => {
    at += n;
    return ecef.slice(at - n, at);
  };
  const features = shapes.map((s) => {
    const lines = s.lines.map((line) => take(line.length));
    const points = take(s.points.length);
    const vertices = s.vertices.length === 0 ? lines.flat() : take(s.vertices.length);
    return { index: s.index, lines, polygonRings: s.polygonRings, points, vertices };
  });
  return { features, more: rows.length > options.limit };
}

type Coordinates = readonly number[];

/** A GeoJSON geometry's lines, polygon ring indices and points. */
function shapeOf(geometry: unknown) {
  const lines: Coordinates[][] = [];
  const polygonRings: number[][] = [];
  const points: Coordinates[] = [];
  const polygon = (rings: Coordinates[][]) => {
    polygonRings.push(rings.map((ring) => lines.push(ring) - 1));
  };
  const visit = (g: { type: string; coordinates?: unknown; geometries?: unknown[] }) => {
    const c = g.coordinates as never;
    if (g.type === "Point") points.push(c);
    else if (g.type === "MultiPoint") points.push(...(c as Coordinates[]));
    else if (g.type === "LineString") lines.push(c);
    else if (g.type === "MultiLineString") lines.push(...(c as Coordinates[][]));
    else if (g.type === "Polygon") polygon(c);
    else if (g.type === "MultiPolygon") (c as Coordinates[][][]).forEach(polygon);
    else for (const member of g.geometries ?? []) visit(member as typeof g);
  };
  visit(geometry as { type: string });
  return { lines, polygonRings, points };
}

/** Heights of `points` (EPSG:`srid`) on a terrain, `otherwise` where it has none. */
async function terrainHeights(
  db: Queryable,
  terrain: DrapeOn,
  points: readonly Coordinates[],
  srid: number,
  otherwise: number,
): Promise<number[]> {
  const inGrid =
    terrain.srid === srid
      ? points
      : await transformBetween(
          db,
          points.map((p): Vec3 => [p[0] ?? 0, p[1] ?? 0, 0]),
          srid,
          terrain.srid,
        );
  return inGrid.map(([x = 0, y = 0]) => heightAt(terrain, x, y) ?? otherwise);
}

/** A feature's attributes as its file gave them; undefined when there is none. */
export async function mapFeatureProperties(
  db: Queryable,
  id: string,
  index: number,
): Promise<Record<string, unknown> | undefined> {
  const { rows } = await db.query<{ properties: Record<string, unknown> }>(
    "select properties from epsq.map_feature where layer_id = $1 and index = $2",
    [id, index],
  );
  return rows[0]?.properties;
}

/** A matched point: a pixel of the image and where it lies on the surface. */
export interface FacadePoint {
  /** Column and row, in pixels from the top-left corner. */
  readonly image: readonly [number, number];
  /** On the surface: EPSG:4978 as the editor gives and reads it, the database CRS stored. */
  readonly at: Vec3;
}

export interface FacadeImage {
  readonly id: string;
  readonly name: string;
  readonly source: Source;
  readonly surface: string;
  readonly mediaType: string;
  readonly width: number;
  readonly height: number;
  readonly points: readonly FacadePoint[];
  readonly addedBy: string;
  readonly addedAt: string;
}

export interface NewFacadeImage {
  /** Its id, a UUID, when an operation names it already. */
  readonly id?: string;
  readonly name: string;
  readonly surface: string;
  readonly mediaType: string;
  readonly image: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly points: readonly FacadePoint[];
  readonly source: Omit<Source, "id">;
  readonly person: string;
}

/** Store an image laid on a surface, with its source; answers it. */
export async function addFacadeImage(db: Queryable, image: NewFacadeImage): Promise<FacadeImage> {
  const person = await findOrCreatePerson(db, image.person);
  const source = await insertSource(db, image.source);
  const { rows } = await db.query<{ id: string }>(
    `insert into epsq.facade_image (name, source_id, surface_objectid, media_type, image, width,
       height, points, added_by, id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10::uuid, gen_random_uuid()))
     returning id::text`,
    [
      image.name,
      source.id,
      image.surface,
      image.mediaType,
      image.image,
      image.width,
      image.height,
      JSON.stringify(await storedPoints(db, image.points)),
      person.id,
      image.id ?? null,
    ],
  );
  const [added] = await listFacadeImages(db, { id: rows[0]?.id ?? "" });
  if (added === undefined) throw new Error("the facade image just stored cannot be read");
  return added;
}

const storedPoints = async (db: Queryable, points: readonly FacadePoint[]) => {
  const at = await transformBetween(
    db,
    points.map((p) => p.at),
    4978,
    "database",
  );
  return points.map((p, i) => ({ image: p.image, at: at[i] }));
};

/** The images not retired, oldest first: those on `surface`, or the one `id`, when given. */
export async function listFacadeImages(
  db: Queryable,
  only: { readonly id?: string; readonly surface?: string } = {},
): Promise<FacadeImage[]> {
  const { rows } = await db.query<{
    id: string;
    name: string;
    surface_objectid: string;
    media_type: string;
    width: number;
    height: number;
    points: { image: [number, number]; at: Vec3 }[];
    added_by: string;
    added_at: Date;
    source: SourceJson;
  }>(
    `select i.id::text, i.name, i.surface_objectid, i.media_type, i.width, i.height, i.points,
            a.name as added_by, i.added_at, ${SOURCE_JSON} as source
       from epsq.facade_image i
       join epsq.source s on s.id = i.source_id
       join epsq.agent a on a.id = i.added_by
      where i.retired_at is null and ($1::uuid is null or i.id = $1)
        and ($2::text is null or i.surface_objectid = $2)
      order by i.added_at, i.id`,
    [only.id ?? null, only.surface ?? null],
  );
  const all = rows.flatMap((r) => r.points.map((p) => p.at));
  const ecef = await transformBetween(db, all, "database", 4978);
  let at = 0;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    source: sourceOf(r.source),
    surface: r.surface_objectid,
    mediaType: r.media_type,
    width: r.width,
    height: r.height,
    points: r.points.map((p) => ({ image: p.image, at: ecef[at++] ?? p.at })),
    addedBy: r.added_by,
    addedAt: r.added_at.toISOString(),
  }));
}

/** An image's bytes and media type; undefined when there is none not retired. */
export async function facadeImageBytes(
  db: Queryable,
  id: string,
): Promise<{ readonly mediaType: string; readonly bytes: Uint8Array } | undefined> {
  const { rows } = await db.query<{ media_type: string; image: Buffer }>(
    "select media_type, image from epsq.facade_image where id = $1 and retired_at is null",
    [id],
  );
  const row = rows[0];
  return row === undefined ? undefined : { mediaType: row.media_type, bytes: row.image };
}

/** Match an image's points anew; undefined when there is no such image not retired. */
export async function setFacadePoints(
  db: Queryable,
  id: string,
  points: readonly FacadePoint[],
): Promise<FacadeImage | undefined> {
  const { rows } = await db.query(
    "update epsq.facade_image set points = $2 where id = $1 and retired_at is null returning id",
    [id, JSON.stringify(await storedPoints(db, points))],
  );
  if (rows.length === 0) return undefined;
  return (await listFacadeImages(db, { id }))[0];
}

/** Retire an image: no longer shown, kept in the ledger. False if none. */
export async function retireFacadeImage(
  db: Queryable,
  id: string,
  person: string,
): Promise<boolean> {
  const agent = await findOrCreatePerson(db, person);
  const { rows } = await db.query(
    `update epsq.facade_image set retired_by = $2, retired_at = now()
      where id = $1 and retired_at is null returning id`,
    [id, agent.id],
  );
  return rows.length === 1;
}

/** Heights at one point side by side in the model's height system. */
export interface HeightsHere {
  /** The point in the database CRS: its height is the model's there. */
  readonly at: Vec3;
  readonly databaseSrid: number;
  /** Each terrain layer covering the point, most recent first, with its vertical datum. */
  readonly terrains: readonly {
    readonly id: string;
    readonly name: string;
    readonly verticalSrid?: number;
    readonly height: number;
  }[];
  /** The nearest feature with heights of each vector layer, within `reach` in plan. */
  readonly references: readonly {
    readonly layerId: string;
    readonly name: string;
    readonly index: number;
    readonly height: number;
    readonly distance: number;
  }[];
}

/**
 * The model's, the terrains' and the vector references' heights at `point` (EPSG:4978), so one
 * can tell which is off. `grid` reads a terrain layer's grid, from a cache if there is one.
 */
export async function heightsAt(
  db: Queryable,
  point: Vec3,
  reach: number,
  grid: (id: string) => Promise<DrapeOn | undefined>,
): Promise<HeightsHere> {
  const [at = point] = await transformBetween(db, [point], 4978, "database");
  const { rows: srs } = await db.query<{ srid: number }>("select srid from citydb.database_srs");
  const databaseSrid = srs[0]?.srid ?? 0;
  const [x, y] = at;
  const covering = await terrainsAt(db, [[x, y]], databaseSrid);
  const terrains = [];
  for (const { layer, points } of covering) {
    const layerGrid = await grid(layer.id);
    const [px = 0, py = 0] = points[0] ?? [];
    const height = layerGrid === undefined ? undefined : heightAt(layerGrid, px, py);
    if (height === undefined) continue;
    const { id, name, verticalSrid } = layer;
    terrains.push({ id, name, ...(verticalSrid === undefined ? {} : { verticalSrid }), height });
  }
  // The point of each feature with heights nearest the vertical through the point.
  const { rows } = await db.query<{
    layer_id: string;
    name: string;
    index: number;
    height: number;
    distance: number;
  }>(
    `with d as (select srid from citydb.database_srs),
          p as (select st_setsrid(st_makepoint($1, $2), d.srid) as p,
                       st_setsrid(st_makeline(st_makepoint($1, $2, -10000),
                                              st_makepoint($1, $2, 10000)), d.srid) as v
                  from d)
     select distinct on (l.id) l.id::text as layer_id, l.name, f.index,
            st_z(st_3dclosestpoint(g.g, p.v)) as height, st_distance(g.g, p.p) as distance
       from epsq.map_layer l
       join epsq.map_feature f on f.layer_id = l.id
       cross join p cross join d
       cross join lateral (select st_transform(f.geometry, d.srid) as g) g
      where l.retired_at is null and l.kind = 'vector' and st_zmflag(f.geometry) in (2, 3)
        and f.geometry && st_transform(st_expand(p.p, $3), l.srid)
        and st_dwithin(g.g, p.p, $3)
      order by l.id, st_distance(g.g, p.p)`,
    [x, y, reach],
  );
  return {
    at,
    databaseSrid,
    terrains,
    references: rows.map((r) => ({
      layerId: r.layer_id,
      name: r.name,
      index: r.index,
      height: r.height,
      distance: r.distance,
    })),
  };
}
