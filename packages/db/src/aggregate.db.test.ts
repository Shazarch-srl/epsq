/**
 * Summing up found features against the dev 3DCityDB, inside a rolled-back transaction.
 * Run with `pnpm test:db`.
 */
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { aggregateFeatures } from "./aggregate.ts";
import { loadRegistry } from "./metadata.ts";
import { seedBuilding } from "./test-support.ts";

const configured = process.env.PGHOST !== undefined;
const SEEDED = { className: "bldg:Building", text: "epsq-test-building" };

describe.skipIf(!configured)("aggregateFeatures on 3DCityDB", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;
  let registry: Registry;

  beforeAll(async () => {
    pool = new pg.Pool();
    registry = await loadRegistry(pool);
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

  it("groups found features by a property's values and sums a part of another", async () => {
    const answer = await aggregateFeatures(tx, registry, SEEDED, {
      by: { property: "bldg:function" },
      of: "con:height/con:value",
      limit: 10,
    });
    expect(answer).toEqual({
      features: 1,
      groups: [
        {
          key: "9998",
          features: 1,
          figures: { counted: 1, sum: 8.55, mean: 8.55, min: 8.55, max: 8.55 },
        },
      ],
    });
  });

  it("groups by class, and puts the features without the property in a group of their own", async () => {
    expect(await aggregateFeatures(tx, registry, SEEDED, { by: "class", limit: 10 })).toEqual({
      features: 1,
      groups: [{ key: "bldg:Building", features: 1 }],
    });
    const without = await aggregateFeatures(tx, registry, SEEDED, {
      by: { property: "bldg:roofType" },
      limit: 10,
    });
    expect(without.groups).toEqual([{ features: 1 }]);
  });

  it("answers no groups when the query finds nothing", async () => {
    const none = { ...SEEDED, text: "no-such-feature" };
    expect(await aggregateFeatures(tx, registry, none, { limit: 10 })).toEqual({
      features: 0,
      groups: [],
    });
  });
});
