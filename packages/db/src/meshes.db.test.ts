/** Meshes and point transforms against the dev 3DCityDB (PostGIS). Run with `pnpm test:db`. */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type BBox,
  readFeatureExtent,
  readMeshes,
  readVersionMesh,
  transformPoints,
} from "./meshes.ts";
import { seedBuilding } from "./test-support.ts";

const configured = process.env.PGHOST !== undefined;

describe.skipIf(!configured)("transformPoints on 3DCityDB", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = new pg.Pool();
  });
  afterAll(() => pool?.end());

  it("goes to EPSG:4978 and back within a millimetre, keeping order", async () => {
    const points = [
      [392950, 5819700, 36],
      [392960, 5819708, 42],
    ] as const;
    const ecef = await transformPoints(pool, points, "to-ecef");
    expect(ecef).toHaveLength(2);
    // Earth-centred coordinates of Berlin are millions of metres from the origin.
    expect(Math.hypot(...(ecef[0] ?? [0, 0, 0]))).toBeGreaterThan(6_300_000);
    const back = await transformPoints(pool, ecef, "to-database");
    const error = Math.max(
      ...back.flatMap((p, i) => p.map((c, k) => Math.abs(c - (points[i]?.[k] ?? 0)))),
    );
    expect(error).toBeLessThan(0.001);
  });

  it("answers nothing for no points", async () => {
    expect(await transformPoints(pool, [], "to-ecef")).toEqual([]);
  });
});

describe.skipIf(!configured)("readMeshes on 3DCityDB", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = new pg.Pool();
  });
  afterAll(() => pool?.end());

  it("combines the envelopes of selected current features and projects their corners", async () => {
    const { rows } = await pool.query<{ objectid: string; bbox: BBox }>(
      `select objectid, array[st_xmin(envelope), st_ymin(envelope),
                                st_xmax(envelope), st_ymax(envelope)] as bbox
         from citydb.feature
        where termination_date is null and envelope is not null and objectid is not null
        order by id limit 2`,
    );
    const extent = await readFeatureExtent(
      pool,
      rows.map((r) => r.objectid),
    );
    if (rows.length === 0) {
      expect(extent).toBeUndefined();
      return;
    }
    expect(extent?.bbox).toEqual([
      Math.min(...rows.map((r) => r.bbox[0])),
      Math.min(...rows.map((r) => r.bbox[1])),
      Math.max(...rows.map((r) => r.bbox[2])),
      Math.max(...rows.map((r) => r.bbox[3])),
    ]);
    expect(extent?.corners).toHaveLength(8);
    const [first] = await transformPoints(pool, extent?.corners ?? [], "to-database");
    expect(first?.[0]).toBeCloseTo(extent?.bbox[0] ?? 0, 3);
    expect(first?.[1]).toBeCloseTo(extent?.bbox[1] ?? 0, 3);
    expect(await readFeatureExtent(pool, ["epsq-test-unknown-feature-extent"])).toBeUndefined();
  });

  it("sends the features buildings contain, depth first, each drawn once", async () => {
    // A building with a part, from the dev data (Berlin LoD 2 has 962 of them).
    const { rows } = await pool.query<{ objectid: string; bbox: BBox }>(
      `select b.objectid, array[st_xmin(b.envelope), st_ymin(b.envelope),
                                st_xmax(b.envelope), st_ymax(b.envelope)] as bbox
         from citydb.feature b
         join citydb.objectclass bo on bo.id = b.objectclass_id and bo.classname = 'Building'
         join citydb.property p on p.feature_id = b.id and p.val_relation_type = 1
         join citydb.feature part on part.id = p.val_feature_id and part.termination_date is null
         join citydb.objectclass po on po.id = part.objectclass_id and po.classname = 'BuildingPart'
        where b.termination_date is null limit 1`,
    );
    const sample = rows[0];
    if (sample === undefined) return; // no building parts in this database
    const batch = await readMeshes(pool, sample.bbox, 50);
    const { features, featureIndex } = batch;

    const building = features.findIndex((f) => f.objectid === sample.objectid);
    const part = features.findIndex(
      (f) => f.parent === building && f.className === "bldg:BuildingPart",
    );
    expect(part).toBeGreaterThan(building);
    // The part's surfaces are features of their own, under the part.
    expect(features.some((f) => f.parent === part)).toBe(true);
    // A parent comes before what it contains, and vertices follow the features' order, so
    // every feature's vertices are one run.
    expect(features.every((f, i) => f.parent === undefined || f.parent < i)).toBe(true);
    expect(featureIndex.every((f, i) => i === 0 || f >= (featureIndex[i - 1] ?? 0))).toBe(true);
    // No feature that contains drawn features draws its own geometry (the xlinked solid copy).
    const containing = new Set(features.flatMap((f) => (f.parent === undefined ? [] : [f.parent])));
    expect(featureIndex.some((f) => containing.has(f))).toBe(false);
  });
});

describe.skipIf(!configured)("readVersionMesh on 3DCityDB", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = new pg.Pool();
  });
  afterAll(() => pool?.end());

  it("draws a terminated version with the rows it contained then", async () => {
    // The seeded building and roof, as a commit leaves the rows it replaced: terminated.
    const tx = await pool.connect();
    try {
      await tx.query("begin");
      await seedBuilding(tx);
      const { rows } = await tx.query<{ id: number }>(
        `update citydb.feature
            set termination_date = timestamptz '2026-02-01T00:00:00Z',
                envelope = st_setsrid(st_3dmakebox(st_makepoint(392950, 5819700, 10),
                             st_makepoint(392960, 5819710, 12)), (select srid from citydb.database_srs))
          where objectid in ('epsq-test-building', 'epsq-test-roof')
          returning id::int`,
      );
      const building = Math.min(...rows.map((r) => r.id));
      const batch = await readVersionMesh(tx, building);
      expect(batch?.features.map((f) => f.objectid)).toEqual([
        "epsq-test-building",
        "epsq-test-roof",
      ]);
      expect(batch?.indices.length).toBeGreaterThan(0);
    } finally {
      await tx.query("rollback");
      tx.release();
    }
  });

  it("answers nothing for a row that does not exist", async () => {
    expect(await readVersionMesh(pool, 2 ** 31 - 1)).toBeUndefined();
  });
});
