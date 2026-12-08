/** Reading a current feature's geometry back for checks, on the dev 3DCityDB. `pnpm test:db`. */
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readGeometryTree } from "./geometry-tree.ts";
import { seedBuilding } from "./test-support.ts";

const configured = process.env.PGHOST !== undefined;

describe.skipIf(!configured)("readGeometryTree on 3DCityDB", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;
  beforeAll(() => {
    pool = new pg.Pool();
  });
  afterAll(() => pool?.end());
  beforeEach(async () => {
    tx = await pool.connect();
    await tx.query("begin");
    await seedBuilding(tx);
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  it("reads the feature and what it contains, with their polygons and the ids 3DCityDB keeps", async () => {
    await tx.query(
      `update citydb.geometry_data
          set geometry_properties = '{"type": 8, "objectId": "roof-ms", "children": [{"type": 5, "objectId": "roof-poly", "geometryIndex": 0}]}'
        where feature_id = (select id from citydb.feature where objectid = 'epsq-test-roof')`,
    );
    expect(await readGeometryTree(tx, "epsq-test-building")).toEqual({
      objectid: "epsq-test-building",
      geometries: [],
      children: [
        {
          property: "core:boundary",
          feature: {
            objectid: "epsq-test-roof",
            geometries: [
              {
                geometry: {
                  type: "MultiSurface",
                  objectid: "roof-ms",
                  polygons: [
                    {
                      objectid: "roof-poly",
                      exterior: [
                        [0, 0, 10],
                        [10, 0, 10],
                        [10, 10, 12],
                        [0, 0, 10],
                      ],
                      interiors: [],
                    },
                  ],
                },
              },
            ],
            children: [],
          },
        },
      ],
    });
  });

  it("names geometries and polygons by their place when 3DCityDB keeps no id", async () => {
    const roof = await readGeometryTree(tx, "epsq-test-roof");
    expect(
      roof?.geometries.map((g) => [g.geometry.objectid, g.geometry.polygons[0]?.objectid]),
    ).toEqual([["epsq-test-roof-geometry-1", "epsq-test-roof-geometry-1-1"]]);
  });

  it("reads nothing for a feature with no current version", async () => {
    await tx.query(
      "update citydb.feature set termination_date = now() where objectid = 'epsq-test-building'",
    );
    expect(await readGeometryTree(tx, "epsq-test-building")).toBeUndefined();
    expect(await readGeometryTree(tx, "epsq-no-such-feature")).toBeUndefined();
  });
});
