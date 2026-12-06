/**
 * Feature selection and completeness counts against the dev 3DCityDB, inside a rolled-back transaction.
 * Run with `pnpm test:db`.
 */

import type { FeatureQuery } from "@epsq/core";
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  attributesOf,
  countMissing,
  findFeatures,
  listFeatures,
  propertyNamesOf,
  selectFeatures,
} from "./features.ts";
import { loadRegistry } from "./metadata.ts";
import { seedBuilding } from "./test-support.ts";

const configured = process.env.PGHOST !== undefined;
const BUILDING = "bldg:Building";

describe.skipIf(!configured)("selectFeatures on 3DCityDB", () => {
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

  const select = (where?: { property: string; value?: string }) =>
    selectFeatures(tx, registry, {
      className: BUILDING,
      limit: 10_000,
      ...(where ? { where } : {}),
    });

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
    const one = await selectFeatures(tx, registry, { className: BUILDING, limit: 1 });
    expect(one.objectids).toHaveLength(1);
    expect(one.total).toBe(all.total - 1);
  });
});

describe.skipIf(!configured)("findFeatures on 3DCityDB", () => {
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
    // Far from any dev data, so an area around it finds nothing else.
    await tx.query(
      `update citydb.feature set identifier = 'urn:test:FIND-ME',
         envelope = st_geomfromtext('POLYGON Z ((900000 9000000 0, 900010 9000000 0,
           900010 9000010 12, 900000 9000010 12, 900000 9000000 0))',
           (select srid from citydb.database_srs))
       where objectid = 'groma-test-building'`,
    );
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  const find = async (query: FeatureQuery) =>
    (await findFeatures(tx, registry, query, { limit: 10_000, offset: 0 })).features.map(
      (f) => f.objectid,
    );
  const HERE = "groma-test-building";
  const cond = (property: string, op: string, value?: string) =>
    ({ where: [{ property, op, ...(value === undefined ? {} : { value }) }] }) as FeatureQuery;

  it("finds by text in the objectid or the identifier, LIKE signs taken literally", async () => {
    expect(await find({ text: "find-me" })).toEqual([HERE]);
    expect(await find({ text: "GROMA-TEST" })).toEqual([HERE]);
    expect(await find({ text: "groma_test" })).toEqual([]);
  });

  it("finds a class with its subclasses, and features below the top level by class", async () => {
    expect(await find({ className: "bldg:AbstractBuilding", text: "groma-test" })).toEqual([HERE]);
    expect(await find({ className: "con:RoofSurface", text: "groma-test" })).toEqual([
      "groma-test-roof",
    ]);
    expect(await find({ text: "groma-test-roof" })).toEqual([]);
  });

  it("compares attributes as text, as numbers, and by a part of a property", async () => {
    const here = async (query: FeatureQuery) =>
      (await find({ ...query, text: "groma-test" })).includes(HERE);
    expect(await here(cond("bldg:function", "=", "9998"))).toBe(true);
    expect(await here(cond("bldg:function", "!=", "9998"))).toBe(false);
    expect(await here(cond("bldg:function", "!=", "1000"))).toBe(true);
    expect(await here(cond("bldg:function", "contains", "99"))).toBe(true);
    expect(await here(cond("con:height/con:value", ">", "8"))).toBe(true);
    expect(await here(cond("con:height/con:value", "<=", "8.5"))).toBe(false);
    expect(await here(cond("con:height/con:status", "=", "measured"))).toBe(true);
    expect(await here(cond("con:height", "present"))).toBe(true);
    expect(await here(cond("bldg:roofType", "missing"))).toBe(true);
    expect(await here(cond("bldg:roofType", "present"))).toBe(false);
  });

  it("finds by area, a box or a ring, by the feature's envelope", async () => {
    expect(await find({ area: { bbox: [899990, 8999990, 900001, 9000001] } })).toEqual([HERE]);
    expect(await find({ area: { bbox: [899000, 8999000, 899100, 8999100] } })).toEqual([]);
    const triangle = (x: number) => ({
      ring: [
        [x, 9000005],
        [x + 100, 9000005],
        [x + 100, 9000105],
      ] as [number, number][],
    });
    expect(await find({ area: triangle(900005) })).toEqual([HERE]);
    expect(await find({ area: triangle(900050) })).toEqual([]);
  });

  it("lists the attributes in use, with parts of properties and few values", async () => {
    const attributes = await attributesOf(tx, registry, "bldg:AbstractBuilding");
    const named = new Map(attributes.map((a) => [a.property, a]));
    expect(named.get("bldg:function")?.features).toBeGreaterThan(0);
    expect(named.get("con:height/con:value")?.numeric).toBe(true);
    expect(named.get("con:height/con:status")).toMatchObject({ numeric: false });
    expect(named.get("con:height/con:status")?.values).toContain("measured");
    // References and geometries hold no value to compare.
    expect(named.has("core:boundary")).toBe(false);
    expect(named.has("con:height")).toBe(false);
  });

  it("answers a page with names and the total of every match", async () => {
    const all = await findFeatures(
      tx,
      registry,
      { className: "bldg:Building" },
      {
        limit: 2,
        offset: 0,
      },
    );
    expect(all.features).toHaveLength(2);
    expect(all.total).toBeGreaterThan(2);
    const next = await findFeatures(
      tx,
      registry,
      { className: "bldg:Building" },
      {
        limit: 2,
        offset: 2,
      },
    );
    expect((next.features[0]?.objectid ?? "") > (all.features[1]?.objectid ?? "")).toBe(true);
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
    const without = await selectFeatures(tx, registry, {
      className: BUILDING,
      limit: 1,
      where: { property: "bldg:roofType" },
    });
    const all = await selectFeatures(tx, registry, { className: BUILDING, limit: 1 });
    expect(building).toEqual({
      className: BUILDING,
      property: "bldg:roofType",
      features: all.total,
      missing: without.total,
    });
    expect(counts.every((c) => c.property === "bldg:roofType")).toBe(true);
  });
});
