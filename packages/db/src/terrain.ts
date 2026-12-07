/**
 * Terrain reference layers (ADR-0021): DTM grids kept in `epsq.terrain` beside the model, with
 * the source each comes from and the person who added it, and meshed for the 3D view.
 */
import type { Source } from "@epsq/core";
import {
  type MeshBatch,
  surfaceMeshBatch,
  type TerrainGrid,
  terrainSurface,
  type Vec3,
} from "@epsq/geometry";
import { findOrCreatePerson, insertSource } from "./ledger.ts";
import type { Queryable } from "./queryable.ts";

/** A terrain layer as the editor lists it: where it is and where it comes from, no heights. */
export interface TerrainLayer {
  readonly id: string;
  readonly name: string;
  readonly source: Source;
  readonly srid: number;
  /** The vertical datum's EPSG code; absent when stated unknown. */
  readonly verticalSrid?: number;
  readonly west: number;
  readonly north: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly columns: number;
  readonly rows: number;
  readonly minHeight: number;
  readonly maxHeight: number;
  readonly addedBy: string;
  readonly addedAt: string;
}

/** What adding a layer needs: the grid in a CRS PostGIS knows, and the file it came from. */
export interface NewTerrain {
  readonly name: string;
  readonly grid: TerrainGrid & { readonly srid: number };
  readonly verticalSrid: number | undefined;
  readonly source: Omit<Source, "id" | "kind">;
  readonly person: string;
}

/** Whether PostGIS knows the EPSG code `srid`, to place a grid by. */
export async function knownSrid(db: Queryable, srid: number): Promise<boolean> {
  const { rows } = await db.query("select 1 from spatial_ref_sys where srid = $1", [srid]);
  return rows.length > 0;
}

/** Store a layer and the source it comes from (kind `dataset`); answers the layer. */
export async function addTerrain(db: Queryable, terrain: NewTerrain): Promise<TerrainLayer> {
  const { grid } = terrain;
  const person = await findOrCreatePerson(db, terrain.person);
  const source = await insertSource(db, { ...terrain.source, kind: "dataset" });
  let [min, max] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const h of grid.heights) {
    if (h < min) min = h;
    if (h > max) max = h;
  }
  const heights = new Uint8Array(grid.heights.length * 4);
  const view = new DataView(heights.buffer);
  for (const [i, h] of grid.heights.entries()) view.setFloat32(i * 4, h, true);
  const { rows } = await db.query<{ id: string }>(
    `insert into epsq.terrain (name, source_id, srid, vertical_srid, west, north, cell_width,
       cell_height, column_count, row_count, heights, min_height, max_height, added_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id::text`,
    [
      terrain.name,
      source.id,
      grid.srid,
      terrain.verticalSrid ?? null,
      grid.west,
      grid.north,
      grid.cellWidth,
      grid.cellHeight,
      grid.columns,
      grid.rows,
      heights,
      min,
      max,
      person.id,
    ],
  );
  const id = rows[0]?.id;
  const added = id === undefined ? [] : await listTerrains(db, id);
  if (added[0] === undefined) throw new Error("the terrain layer just stored cannot be read");
  return added[0];
}

interface LayerRow {
  readonly id: string;
  readonly name: string;
  readonly srid: number;
  readonly vertical_srid: number | null;
  readonly west: number;
  readonly north: number;
  readonly cell_width: number;
  readonly cell_height: number;
  readonly column_count: number;
  readonly row_count: number;
  readonly min_height: number;
  readonly max_height: number;
  readonly added_by: string;
  readonly added_at: Date;
  readonly source: {
    readonly id: string;
    readonly kind: Source["kind"];
    readonly title: string;
    readonly uri: string | null;
    readonly captured_at: string | null;
    readonly checksum: string | null;
  };
}

/** The layers not retired, oldest first; only `id`'s when given. */
export async function listTerrains(db: Queryable, id?: string): Promise<TerrainLayer[]> {
  const { rows } = await db.query<LayerRow>(
    `select t.id::text, t.name, t.srid, t.vertical_srid, t.west, t.north, t.cell_width,
            t.cell_height, t.column_count, t.row_count, t.min_height, t.max_height,
            a.name as added_by, t.added_at,
            json_build_object('id', s.id, 'kind', s.kind, 'title', s.title, 'uri', s.uri,
                              'captured_at', s.captured_at, 'checksum', s.checksum) as source
       from epsq.terrain t
       join epsq.source s on s.id = t.source_id
       join epsq.agent a on a.id = t.added_by
      where t.retired_at is null and ($1::uuid is null or t.id = $1)
      order by t.added_at, t.id`,
    [id ?? null],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    source: {
      id: r.source.id,
      kind: r.source.kind,
      title: r.source.title,
      ...(r.source.uri === null ? {} : { uri: r.source.uri }),
      ...(r.source.captured_at === null ? {} : { capturedAt: r.source.captured_at }),
      ...(r.source.checksum === null ? {} : { checksum: r.source.checksum }),
    },
    srid: r.srid,
    ...(r.vertical_srid === null ? {} : { verticalSrid: r.vertical_srid }),
    west: r.west,
    north: r.north,
    cellWidth: r.cell_width,
    cellHeight: r.cell_height,
    columns: r.column_count,
    rows: r.row_count,
    minHeight: r.min_height,
    maxHeight: r.max_height,
    addedBy: r.added_by,
    addedAt: r.added_at.toISOString(),
  }));
}

/** Retire a layer: it is no longer shown or read, and stays in the ledger. False if none. */
export async function retireTerrain(db: Queryable, id: string, person: string): Promise<boolean> {
  const agent = await findOrCreatePerson(db, person);
  const { rows } = await db.query(
    `update epsq.terrain set retired_by = $2, retired_at = now()
      where id = $1 and retired_at is null returning id`,
    [id, agent.id],
  );
  return rows.length === 1;
}

/**
 * A layer's surface for the 3D view, at most `side` points along its longer side, its points
 * transformed by PostGIS from the layer's CRS to EPSG:4978 as feature meshes are. Undefined
 * when there is no such layer.
 */
export async function terrainMesh(
  db: Queryable,
  id: string,
  side: number,
): Promise<MeshBatch | undefined> {
  const { rows } = await db.query<{
    srid: number;
    west: number;
    north: number;
    cell_width: number;
    cell_height: number;
    column_count: number;
    row_count: number;
    heights: Buffer;
  }>(
    `select srid, west, north, cell_width, cell_height, column_count, row_count, heights
       from epsq.terrain where id = $1 and retired_at is null`,
    [id],
  );
  const row = rows[0];
  if (row === undefined) return undefined;
  // Copied out: a Buffer's bytes need not be aligned for a Float32Array.
  const bytes = new Uint8Array(row.heights);
  const view = new DataView(bytes.buffer);
  const heights = new Float32Array(row.column_count * row.row_count);
  for (let i = 0; i < heights.length; i++) heights[i] = view.getFloat32(i * 4, true);
  const grid: TerrainGrid = {
    columns: row.column_count,
    rows: row.row_count,
    west: row.west,
    north: row.north,
    cellWidth: row.cell_width,
    cellHeight: row.cell_height,
    heights,
  };
  const step = Math.max(1, Math.ceil(Math.max(grid.columns, grid.rows) / side));
  const { points, indices } = terrainSurface(grid, step);
  const ecef = await toEcef(db, points, row.srid);
  const origin = ecef[Math.floor(ecef.length / 2)] ?? [0, 0, 0];
  return surfaceMeshBatch(
    origin,
    { id: 0, objectid: id, className: "terrain" },
    "terrain",
    ecef,
    indices,
  );
}

/** Points from EPSG:`srid` to EPSG:4978 by PostGIS. */
export async function toEcef(
  db: Queryable,
  points: readonly Vec3[],
  srid: number,
): Promise<Vec3[]> {
  if (points.length === 0) return [];
  const { rows } = await db.query<{ x: number; y: number; z: number }>(
    `select st_x(p) as x, st_y(p) as y, st_z(p) as z
       from (select st_transform(st_setsrid(st_makepoint(x, y, z), $4), 4978) as p, n
               from unnest($1::float8[], $2::float8[], $3::float8[]) with ordinality as u(x, y, z, n)) t
      order by n`,
    [points.map((p) => p[0]), points.map((p) => p[1]), points.map((p) => p[2]), srid],
  );
  return rows.map((r): Vec3 => [r.x, r.y, r.z]);
}
