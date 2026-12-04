/**
 * Feature selection and completeness counts against the dev 3DCityDB, inside a rolled-back transaction.
 * Run with `pnpm test:db`.
 */
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { countMissing, listFeatures, propertyNamesOf, selectFeatures } from "./features.ts";
import { loadRegistry } from "./metadata.ts";
import { seedBuilding } from "./test-support.ts";

const configured = process.env.PGHOST !== undefined;
const BUILDING = "bldg:Building";

describe.skipIf(!configured)("selectFeatures on 3DCityDB", () => {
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

  const select = (where?: { property: string; value?: string }) =>
    selectFeatures(tx, { className: BUILDING, limit: 10_000, ...(where ? { where } : {}) });

  it("selects by a property value compared as text", async () => {
    const byCode = await select({ property: "bldg:function", value: "9998" });
    expect(byCode.objectids).toContain("groma-test-building");
    expect(byCode.total).toBe(byCode.objectids.length);
    const none = await select({ property: "bldg:function", value: "no such code" });
    expect(none).toEqual({ total: 0, objectids: [] });
  });

  it("lists by search over objectids, top-level features only, with LIKE signs taken literally", async () => {
    const found = await listFeatures(tx, { search: "GROMA-TEST", limit: 50, offset: 0 });
    expect(found.map((f) => f.objectid)).toContain("groma-test-building");
    expect(found.map((f) => f.objectid)).not.toContain("groma-test-roof");
    expect(await listFeatures(tx, { search: "groma%test", limit: 50, offset: 0 })).toEqual([]);
    const ofClass = await listFeatures(tx, {
      className: BUILDING,
      search: "groma-test",
      limit: 50,
      offset: 0,
    });
    expect(ofClass.map((f) => f.objectid)).toEqual(["groma-test-building"]);
  });

  it("selects features without a property", async () => {
    const withoutRoofType = await select({ property: "bldg:roofType" });
    expect(withoutRoofType.objectids).toContain("groma-test-building");
    const withoutFunction = await select({ property: "bldg:function" });
    expect(withoutFunction.objectids).not.toContain("groma-test-building");
  });

  it("never selects children or terminated versions, and counts beyond the limit", async () => {
    const all = await select();
    expect(all.objectids).not.toContain("groma-test-roof");
    await tx.query(
      "update citydb.feature set termination_date = now() where objectid = 'groma-test-building'",
    );
    expect((await select()).objectids).not.toContain("groma-test-building");
    const one = await selectFeatures(tx, { className: BUILDING, limit: 1 });
    expect(one.objectids).toHaveLength(1);
    expect(one.total).toBe(all.total - 1);
  });
});

describe.skipIf(!configured)("completeness queries on 3DCityDB", () => {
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

  it("names the top-level properties of current versions", async () => {
    const names = await propertyNamesOf(tx, ["groma-test-building", "no-such-feature"]);
    expect(names.get("groma-test-building")?.has("bldg:function")).toBe(true);
    expect(names.get("groma-test-building")?.has("bldg:roofType")).toBe(false);
    expect(names.has("no-such-feature")).toBe(false);
  });

  it("counts features missing a required property per concrete class", async () => {
    const registry = await loadRegistry(tx);
    const counts = await countMissing(tx, registry, [
      { class: "bldg:AbstractBuilding", properties: ["bldg:roofType"] },
    ]);
    const building = counts.find((c) => c.className === BUILDING);
    const without = await selectFeatures(tx, {
      className: BUILDING,
      limit: 1,
      where: { property: "bldg:roofType" },
    });
    const all = await selectFeatures(tx, { className: BUILDING, limit: 1 });
    expect(building).toEqual({
      className: BUILDING,
      property: "bldg:roofType",
      features: all.total,
      missing: without.total,
    });
    expect(counts.every((c) => c.property === "bldg:roofType")).toBe(true);
  });
});
