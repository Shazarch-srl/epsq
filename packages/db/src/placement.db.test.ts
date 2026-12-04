/** Reprojection and ground heights against the dev 3DCityDB (PostGIS). Run with `pnpm test:db`. */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { groundIn, reprojectPlan } from "./placement.ts";

const configured = process.env.PGHOST !== undefined;

describe.skipIf(!configured)("placement on 3DCityDB", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = new pg.Pool();
  });
  afterAll(() => pool?.end());

  it("reprojects WGS 84 longitude and latitude into the database CRS, keeping order", async () => {
    const srid = (await pool.query<{ srid: number }>("select srid from citydb.database_srs"))
      .rows[0]?.srid;
    const points = [
      [13.4, 52.5],
      [13.41, 52.51],
    ] as const;
    const out = await reprojectPlan(pool, points, 4326);
    expect(out).toHaveLength(2);
    // Back to WGS 84 by PostGIS, to check without knowing the database CRS.
    const { rows } = await pool.query<{ x: number; y: number }>(
      `select st_x(p) as x, st_y(p) as y from (select st_transform(st_setsrid(st_makepoint($1, $2), $3), 4326) as p) t`,
      [out?.[1]?.[0], out?.[1]?.[1], srid],
    );
    expect(rows[0]?.x).toBeCloseTo(13.41, 7);
    expect(rows[0]?.y).toBeCloseTo(52.51, 7);
  });

  it("answers undefined for a CRS PostGIS does not know", async () => {
    expect(await reprojectPlan(pool, [[0, 0]], 999_999)).toBeUndefined();
  });

  it("gives the median ground of the features in a box, and none where there are none", async () => {
    const { rows } = await pool.query<{ box: [number, number, number, number]; z: number }>(
      `select array[st_xmin(envelope), st_ymin(envelope), st_xmax(envelope), st_ymax(envelope)] as box,
              st_zmin(envelope) as z
         from citydb.feature f join citydb.objectclass o on o.id = f.objectclass_id
        where f.termination_date is null and o.is_toplevel = 1 and f.envelope is not null
        limit 1`,
    );
    const sample = rows[0];
    if (sample === undefined) return; // an empty database
    const ground = await groundIn(pool, sample.box);
    expect(ground).toEqual(expect.any(Number));
    expect(await groundIn(pool, [0, 0, 1, 1])).toBeUndefined();
  });
});
