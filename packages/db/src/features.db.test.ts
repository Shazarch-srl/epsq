/**
 * Feature selection against the dev 3DCityDB, inside a rolled-back transaction.
 * Run with `pnpm test:db`.
 */
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { selectFeatures } from "./features.ts";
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
