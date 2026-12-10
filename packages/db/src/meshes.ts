/**
 * Renderable meshes of current top-level features in an area, with the features they contain.
 * Geometry is read from GEOMETRY_DATA, transformed to EPSG:4978 by PostGIS and triangulated by
 * @epsq/geometry.
 */
import {
  type BatchSurface,
  buildMeshBatch,
  FILLING_PROPERTY,
  type MeshBatch,
  type Polygon,
  type Vec3,
} from "@epsq/geometry";
import { CURRENT } from "./features.ts";
import type { Queryable } from "./queryable.ts";

/** Area in the database CRS: [minX, minY, maxX, maxY]. */
export type BBox = readonly [number, number, number, number];

export interface FeatureExtent {
  readonly bbox: BBox;
  /** Corners of the database envelope, projected into the viewport's EPSG:4978. */
  readonly corners: readonly Vec3[];
}

/** The combined envelope of the current selection, or undefined if none has an envelope. */
export async function readFeatureExtent(
  db: Queryable,
  objectids: readonly string[],
): Promise<FeatureExtent | undefined> {
  if (objectids.length === 0) return undefined;
  const { rows } = await db.query<{
    min_x: number | null;
    min_y: number | null;
    min_z: number | null;
    max_x: number | null;
    max_y: number | null;
    max_z: number | null;
  }>(
    `select st_xmin(box) as min_x, st_ymin(box) as min_y, st_zmin(box) as min_z,
            st_xmax(box) as max_x, st_ymax(box) as max_y, st_zmax(box) as max_z
       from (select st_3dextent(f.envelope) as box
               from citydb.feature f where ${CURRENT} and f.objectid = any($1::text[])) e`,
    [objectids],
  );
  const extent = rows[0];
  if (extent === undefined) return undefined;
  const { min_x, min_y, min_z, max_x, max_y, max_z } = extent;
  if (
    min_x === null ||
    min_y === null ||
    min_z === null ||
    max_x === null ||
    max_y === null ||
    max_z === null
  ) {
    return undefined;
  }
  const points = [min_x, max_x].flatMap((x) =>
    [min_y, max_y].flatMap((y) => [min_z, max_z].map((z): Vec3 => [x, y, z])),
  );
  return {
    bbox: [min_x, min_y, max_x, max_y],
    corners: await transformPoints(db, points, "to-ecef"),
  };
}

/** The square of half-side `radius` (metres) around an Earth-centred point, in the database CRS. */
export async function bboxAround(db: Queryable, ecef: Vec3, radius: number): Promise<BBox> {
  const { rows } = await db.query<{ x: number; y: number }>(
    `select st_x(p) as x, st_y(p) as y
       from (select st_transform(st_setsrid(st_makepoint($1, $2, $3), 4978),
                    (select srid from citydb.database_srs)) as p) o`,
    [...ecef],
  );
  const center = rows[0];
  if (center === undefined) throw new Error("PostGIS returned no point");
  return [center.x - radius, center.y - radius, center.x + radius, center.y + radius];
}

interface NodeRow {
  readonly root: number;
  readonly id: number;
  readonly parent: number | null;
  /** The qualified property its parent holds it by, e.g. `con:fillingSurface`. */
  readonly relation: string | null;
  readonly objectid: string;
  readonly class_name: string;
  readonly polygon: { readonly coordinates: readonly (readonly Vec3[])[] } | null;
}

/**
 * Meshes of up to `limit` top-level features whose envelope meets `bbox`, with the features
 * they contain (parts, surfaces), so any of them can be selected and framed in the view.
 *
 * Each polygon belongs to the feature whose geometry it is. A feature's own geometry is drawn
 * only when it contains no feature with geometry but the openings that fill its holes: 3DCityDB
 * stores a solid that xlinks its surfaces as a full copy (a building's or a building part's
 * `lod2Solid`), so drawing both would double it, while a wall and its door are two surfaces.
 * A feature is drawn at the highest level of detail it has (an LoD 3 shell with openings over
 * its LoD 2 one, ADR-0024). Features come depth first, so each one's vertices are contiguous.
 */
export async function readMeshes(db: Queryable, bbox: BBox, limit: number): Promise<MeshBatch> {
  const { rows: origins } = await db.query<{ x: number; y: number; z: number; srid: number }>(
    `select st_x(p) as x, st_y(p) as y, st_z(p) as z, srid
       from (select st_transform(st_setsrid(st_makepoint(($1::float8 + $3) / 2, ($2::float8 + $4) / 2, 0),
                    d.srid), 4978) as p, d.srid from citydb.database_srs d) o`,
    [...bbox],
  );
  const origin = origins[0];
  if (origin === undefined) throw new Error("PostGIS returned no origin");

  const { rows } = await db.query<NodeRow>(
    treeQuery(
      `select f.id
         from citydb.feature f
         join citydb.objectclass o on o.id = f.objectclass_id
        where ${CURRENT} and o.is_toplevel = 1
          and f.envelope && st_makeenvelope($1, $2, $3, $4, $6)
        order by f.id
        limit $5`,
      CURRENT,
    ),
    // The SRID as a value, not a subquery: with it the planner can estimate how many features
    // the area holds, and joins the tree by hash; guessing a handful, an 800 m area took 24 s, not 1.
    [...bbox, limit, origin.srid],
  );
  return buildMeshBatch([origin.x, origin.y, origin.z], ...treesOf(rows));
}

/**
 * The mesh of one feature version, current or terminated, with the features it contained
 * then: an earlier version's shape, to compare (roadmap R4). Undefined when there is no such
 * row or it has no geometry.
 */
export async function readVersionMesh(db: Queryable, id: number): Promise<MeshBatch | undefined> {
  const { rows: origins } = await db.query<{ x: number; y: number; z: number }>(
    `select st_x(p) as x, st_y(p) as y, st_z(p) as z
       from (select st_transform(st_setsrid(st_makepoint(
                      (st_xmin(f.envelope) + st_xmax(f.envelope)) / 2,
                      (st_ymin(f.envelope) + st_ymax(f.envelope)) / 2, st_zmin(f.envelope)),
                    st_srid(f.envelope)), 4978) as p
               from citydb.feature f where f.id = $1 and f.envelope is not null) o`,
    [id],
  );
  const origin = origins[0];
  if (origin === undefined) return undefined;
  // A version's rows keep pointing at the rows it contained when it was current (ADR-0010).
  const { rows } = await db.query<NodeRow>(treeQuery("select $1::bigint as id", "true"), [id]);
  const batch = buildMeshBatch([origin.x, origin.y, origin.z], ...treesOf(rows));
  return batch.indices.length === 0 ? undefined : batch;
}

/**
 * One row per polygon of the features `top` selects and those they contain, and one with no
 * polygon for a feature that has none of its own; `alive` filters the contained rows.
 */
function treeQuery(top: string, alive: string): string {
  return `with recursive
     top as (${top}),
     tree (root, id, parent, relation) as (
       select id, id, null::bigint, null::text from top
       union all
       select t.root, p.val_feature_id, t.id, pn.alias || ':' || p.name
         from tree t join citydb.property p on p.feature_id = t.id
         join citydb.namespace pn on pn.id = p.namespace_id
        where p.val_relation_type = 1 and p.val_feature_id is not null)
     select t.root::int as root, t.id::int as id, t.parent::int as parent, t.relation, f.objectid,
            n.alias || ':' || o.classname as class_name, st_asgeojson(d.geom)::json as polygon
       from tree t
       join citydb.feature f on f.id = t.id and ${alive}
       join citydb.objectclass o on o.id = f.objectclass_id
       join citydb.namespace n on n.id = o.namespace_id
       left join lateral (
         select max(hp.val_lod) as lod from citydb.property hp
          where hp.feature_id = t.id and hp.val_geometry_id is not null) top on true
       left join citydb.property gp on gp.feature_id = t.id and gp.val_geometry_id is not null
            and gp.val_lod is not distinct from top.lod
       left join citydb.geometry_data g on g.id = gp.val_geometry_id
       left join lateral (
         select x.geom from st_dump(st_transform(g.geometry, 4978)) x
          where st_geometrytype(x.geom) = 'ST_Polygon') d on true
      order by t.root, t.id`;
}

/** The features of the rows, depth first, and the polygons each one draws. */
function treesOf(rows: readonly NodeRow[]): [MeshBatch["features"][number][], BatchSurface[]] {
  const nodes = new Map<number, NodeRow>();
  const polygons = new Map<number, NodeRow[]>();
  const children = new Map<number, number[]>();
  const add = <T>(map: Map<number, T[]>, key: number, value: T) => {
    const list = map.get(key);
    if (list === undefined) map.set(key, [value]);
    else list.push(value);
  };
  for (const row of rows) {
    if (!nodes.has(row.id)) {
      nodes.set(row.id, row);
      if (row.parent !== null) add(children, row.parent, row.id);
    }
    if (row.polygon !== null) add(polygons, row.id, row);
  }
  // Whether a feature or one it contains has a polygon: features without any are left out.
  const drawn = new Map<number, boolean>();
  const draws = (id: number): boolean => {
    let known = drawn.get(id);
    if (known === undefined) {
      const parts = (children.get(id) ?? []).map(draws);
      known = polygons.has(id) || parts.some(Boolean);
      drawn.set(id, known);
    }
    return known;
  };
  const features: MeshBatch["features"][number][] = [];
  const surfaces: BatchSurface[] = [];
  const visit = (id: number, parent: number | undefined) => {
    const node = nodes.get(id);
    if (node === undefined || !draws(id)) return;
    const index =
      features.push({
        id,
        objectid: node.objectid,
        className: node.class_name,
        ...(parent === undefined ? {} : { parent }),
      }) - 1;
    const parts = (children.get(id) ?? []).filter(draws);
    if (parts.every((part) => nodes.get(part)?.relation === FILLING_PROPERTY)) {
      for (const row of polygons.get(id) ?? []) {
        const [exterior = [], ...interiors] = row.polygon?.coordinates ?? [];
        const polygon: Polygon = { exterior, interiors };
        surfaces.push({ feature: index, className: node.class_name, polygon });
      }
    }
    for (const part of parts) visit(part, index);
  };
  for (const node of nodes.values()) if (node.parent === null) visit(node.id, undefined);
  return [features, surfaces];
}

/** Which way `transformPoints` goes: database CRS → Earth-centred, or back. */
export type Transform = "to-ecef" | "to-database";

/**
 * Points between the database CRS and EPSG:4978 by PostGIS, as meshes are drawn, so a point
 * picked in the 3D view and a point drawn there agree with the stored geometry.
 */
export async function transformPoints(
  db: Queryable,
  points: readonly Vec3[],
  direction: Transform,
): Promise<Vec3[]> {
  if (points.length === 0) return [];
  const [from, to] =
    direction === "to-ecef"
      ? ["(select srid from citydb.database_srs)", "4978"]
      : ["4978", "(select srid from citydb.database_srs)"];
  const { rows } = await db.query<{ x: number; y: number; z: number }>(
    `select st_x(p) as x, st_y(p) as y, st_z(p) as z
       from (select st_transform(st_setsrid(st_makepoint(x, y, z), ${from}), ${to}) as p, n
               from unnest($1::float8[], $2::float8[], $3::float8[]) with ordinality as u(x, y, z, n)) t
      order by n`,
    [points.map((p) => p[0]), points.map((p) => p[1]), points.map((p) => p[2])],
  );
  return rows.map((r): Vec3 => [r.x, r.y, r.z]);
}
