/**
 * Placing outlines from elsewhere in the model: reprojecting them into the database CRS by
 * PostGIS, and the ground height of the features already where they go.
 */
import type { Vec2 } from "@epsq/geometry";
import { CURRENT } from "./features.ts";
import type { Queryable } from "./queryable.ts";

/**
 * Plan points in EPSG:`srid` reprojected into the database CRS, in order; undefined when
 * PostGIS does not know the CRS.
 */
export async function reprojectPlan(
  db: Queryable,
  points: readonly Vec2[],
  srid: number,
): Promise<Vec2[] | undefined> {
  const known = await db.query("select 1 from spatial_ref_sys where srid = $1", [srid]);
  if (known.rows.length === 0) return undefined;
  const { rows } = await db.query<{ x: number; y: number }>(
    `select st_x(p) as x, st_y(p) as y
       from (select st_transform(st_setsrid(st_makepoint(x, y), $3::int),
                                 (select srid from citydb.database_srs)) as p, n
               from unnest($1::float8[], $2::float8[]) with ordinality as u(x, y, n)) t
      order by n`,
    [points.map((p) => p[0]), points.map((p) => p[1]), srid],
  );
  return rows.map((r): Vec2 => [r.x, r.y]);
}

/**
 * The median lowest height of the current top-level features meeting the plan box
 * `[minX, minY, maxX, maxY]` (database CRS): the ground new features there most likely stand
 * on. Undefined where there are none.
 */
export async function groundIn(
  db: Queryable,
  box: readonly [number, number, number, number],
): Promise<number | undefined> {
  const { rows } = await db.query<{ ground: number | null }>(
    `select percentile_cont(0.5) within group (order by st_zmin(f.envelope)) as ground
       from citydb.feature f
       join citydb.objectclass o on o.id = f.objectclass_id
      where ${CURRENT} and o.is_toplevel = 1
        and f.envelope && st_makeenvelope($1, $2, $3, $4, (select srid from citydb.database_srs))`,
    [...box],
  );
  const ground = rows[0]?.ground;
  return ground === null || ground === undefined ? undefined : Number(ground);
}
