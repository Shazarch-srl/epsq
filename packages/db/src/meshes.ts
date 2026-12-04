/**
 * Renderable meshes of current top-level features in an area. Geometry is read from
 * GEOMETRY_DATA, transformed to EPSG:4978 by PostGIS and triangulated by @gromatica/geometry.
 */
import {
  type BatchSurface,
  buildMeshBatch,
  type MeshBatch,
  type Polygon,
  type Vec3,
} from "@gromatica/geometry";
import { CURRENT } from "./features.ts";
import type { Queryable } from "./queryable.ts";

/** Area in the database CRS: [minX, minY, maxX, maxY]. */
export type BBox = readonly [number, number, number, number];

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

interface SurfaceRow {
  readonly root: number;
  readonly objectid: string;
  readonly top_class: string;
  readonly own: boolean;
  readonly class_name: string;
  readonly polygon: { readonly coordinates: readonly (readonly Vec3[])[] };
}

/**
 * Meshes of up to `limit` top-level features whose envelope meets `bbox`.
 *
 * A feature is drawn from the geometries of the features it contains (thematic surfaces),
 * which carry their class; its own geometry is used only when it contains none. 3DCityDB
 * stores a solid that xlinks its surfaces as a full copy, so drawing both would double it.
 */
export async function readMeshes(db: Queryable, bbox: BBox, limit: number): Promise<MeshBatch> {
  const { rows: origins } = await db.query<{ x: number; y: number; z: number }>(
    `select st_x(p) as x, st_y(p) as y, st_z(p) as z
       from (select st_transform(st_setsrid(st_makepoint(($1::float8 + $3) / 2, ($2::float8 + $4) / 2, 0),
                    (select srid from citydb.database_srs)), 4978) as p) o`,
    [...bbox],
  );
  const origin = origins[0];
  if (origin === undefined) throw new Error("PostGIS returned no origin");

  const { rows } = await db.query<SurfaceRow>(
    `with recursive
     top as (
       select f.id, f.objectid, tn.alias || ':' || o.classname as class_name
         from citydb.feature f
         join citydb.objectclass o on o.id = f.objectclass_id
         join citydb.namespace tn on tn.id = o.namespace_id
        where ${CURRENT} and o.is_toplevel = 1
          and f.envelope && st_makeenvelope($1, $2, $3, $4, (select srid from citydb.database_srs))
        order by f.id
        limit $5),
     tree (root, id) as (
       select id, id from top
       union all
       select t.root, p.val_feature_id
         from tree t join citydb.property p on p.feature_id = t.id
        where p.val_relation_type = 1 and p.val_feature_id is not null)
     select t.root::int as root, top.objectid, top.class_name as top_class, t.id = t.root as own,
            n.alias || ':' || o.classname as class_name,
            st_asgeojson(d.geom)::json as polygon
       from tree t
       join top on top.id = t.root
       join citydb.feature f on f.id = t.id and ${CURRENT}
       join citydb.objectclass o on o.id = f.objectclass_id
       join citydb.namespace n on n.id = o.namespace_id
       join citydb.geometry_data g on g.feature_id = t.id
      cross join lateral st_dump(st_transform(g.geometry, 4978)) d
      where st_geometrytype(d.geom) = 'ST_Polygon'
      order by t.root, t.id`,
    [...bbox, limit],
  );

  const contained = new Set(rows.filter((r) => !r.own).map((r) => r.root));
  const featureIndex = new Map<number, number>();
  const features: MeshBatch["features"][number][] = [];
  const surfaces: BatchSurface[] = [];
  for (const row of rows) {
    if (row.own && contained.has(row.root)) continue;
    let index = featureIndex.get(row.root);
    if (index === undefined) {
      index = features.push({ id: row.root, objectid: row.objectid, className: row.top_class }) - 1;
      featureIndex.set(row.root, index);
    }
    const [exterior = [], ...interiors] = row.polygon.coordinates;
    const polygon: Polygon = { exterior, interiors };
    surfaces.push({ feature: index, className: row.class_name, polygon });
  }
  return buildMeshBatch([origin.x, origin.y, origin.z], features, surfaces);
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
