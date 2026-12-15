/**
 * Feature selection and completeness counts against the dev 3DCityDB, inside a rolled-back transaction.
 * Run with `pnpm test:db`.
 */

import { type FeatureQuery, MAX_OBJECTIDS } from "@epsq/core";
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { attributesOf } from "./attributes.ts";
import { registerCodelist } from "./codelists.ts";
import { listFeatures, partsAround, propertyNamesOf } from "./features.ts";
import { findFeatures, selectFeatures } from "./find-features.ts";
import { loadRegistry } from "./metadata.ts";
import { countMissing, countOutsideLists } from "./requirements.ts";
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
    expect(byCode.objectids).toContain("epsq-test-building");
    expect(byCode.total).toBe(byCode.objectids.length);
    const none = await select({ property: "bldg:function", value: "no such code" });
    expect(none).toEqual({ total: 0, objectids: [] });
  });

  it("lists by search for a whole objectid, contained features too, with LIKE signs taken literally", async () => {
    const search = async (text: string) =>
      (await listFeatures(tx, { search: text, limit: 50, offset: 0 })).map((f) => f.objectid);
    expect(await search("epsq-test-building")).toEqual(["epsq-test-building"]);
    expect(await search("epsq-test-roof")).toEqual(["epsq-test-roof"]);
    expect(await search("epsq%test")).toEqual([]);
    const ofClass = await listFeatures(tx, {
      className: BUILDING,
      search: "epsq-test-building",
      limit: 50,
      offset: 0,
    });
    expect(ofClass.map((f) => f.objectid)).toEqual(["epsq-test-building"]);
  });

  it("lists a class named ones first, then the others, page after page", async () => {
    const list = (limit: number, offset: number) =>
      listFeatures(tx, { className: BUILDING, limit, offset });
    const named = (await list(10_000, 0)).filter((f) => f.name !== undefined).length;
    // Pages that cross from the named features to the others read as one.
    const across = Math.max(named - 5, 0);
    const whole = await list(20, across);
    const pages = [...(await list(10, across)), ...(await list(10, across + 10))];
    expect(pages).toEqual(whole);
    const all = await list(named + 20, 0);
    expect(all.slice(0, named).every((f) => f.name !== undefined)).toBe(true);
    expect(all.slice(named).every((f) => f.name === undefined)).toBe(true);
  });

  it("selects features without a property", async () => {
    const withoutRoofType = await select({ property: "bldg:roofType" });
    expect(withoutRoofType.objectids).toContain("epsq-test-building");
    const withoutFunction = await select({ property: "bldg:function" });
    expect(withoutFunction.objectids).not.toContain("epsq-test-building");
  });

  it("never selects children or terminated versions, and counts beyond the limit", async () => {
    const all = await select();
    expect(all.objectids).not.toContain("epsq-test-roof");
    await tx.query(
      "update citydb.feature set termination_date = now() where objectid = 'epsq-test-building'",
    );
    expect((await select()).objectids).not.toContain("epsq-test-building");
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
       where objectid = 'epsq-test-building'`,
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
  const HERE = "epsq-test-building";
  const cond = (property: string, op: string, value?: string) =>
    ({ where: [{ property, op, ...(value === undefined ? {} : { value }) }] }) as FeatureQuery;

  it("finds by a whole objectid or identifier, or part of a name, LIKE signs taken literally", async () => {
    await tx.query(
      `insert into citydb.property (feature_id, datatype_id, namespace_id, name, val_string)
       select f.id, (select id from citydb.datatype where typename = 'Code'),
              (select id from citydb.namespace where alias = 'core'), 'name', 'Town hall, wing A'
         from citydb.feature f where f.objectid = 'epsq-test-building'`,
    );
    expect(await find({ text: "urn:test:FIND-ME" })).toEqual([HERE]);
    expect(await find({ text: HERE })).toEqual([HERE]);
    // Part of an identifier would need an index 3DCityDB does not have.
    expect(await find({ text: "FIND-ME" })).toEqual([]);
    expect(await find({ text: "HALL, w" })).toEqual([HERE]);
    expect(await find({ text: "town_hall" })).toEqual([]);
    expect(await find({ text: "town%wing" })).toEqual([]);
  });

  it("finds by volume: each feature's highest-LoD solid, its contained features' added", async () => {
    // A box as a solid, faces outwards, on the far-away test envelope.
    const box = (x: number, y: number, z: number) => {
      const p = (i: number, j: number, k: number) => `${i * x} ${j * y} ${k * z}`;
      const face = (...c: [number, number, number][]) =>
        `((${[...c, c[0] as [number, number, number]].map((v) => p(...v)).join(", ")}))`;
      return `POLYHEDRALSURFACE Z (${[
        face([0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]),
        face([0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]),
        face([0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]),
        face([1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]),
        face([1, 1, 0], [0, 1, 0], [0, 1, 1], [1, 1, 1]),
        face([0, 1, 0], [0, 0, 0], [0, 0, 1], [0, 1, 1]),
      ].join(", ")})`;
    };
    const solid = async (objectid: string, lod: string, wkt: string) =>
      tx.query(
        `with g as (
           insert into citydb.geometry_data (geometry, geometry_properties, feature_id)
           select st_geomfromtext($3, (select srid from citydb.database_srs)), '{"type": 9}', f.id
             from citydb.feature f where f.objectid = $1 returning id, feature_id)
         insert into citydb.property (feature_id, namespace_id, datatype_id, name, val_geometry_id, val_lod)
         select g.feature_id, (select id from citydb.namespace where alias = 'core'),
                (select id from citydb.datatype where typename = 'GeometryProperty'),
                'lod' || $2 || 'Solid', g.id, $2
           from g`,
        [objectid, lod, wkt],
      );
    await solid(HERE, "1", box(10, 10, 6));
    await solid(HERE, "2", box(10, 10, 12));
    await solid("epsq-test-roof", "2", box(2, 2, 2));
    const volume = (op: string, value: number) =>
      find({ text: HERE, measures: [{ measure: "volume", op, value }] } as FeatureQuery);
    // 10 × 10 × 12 at LoD 2, not the LoD 1 box, and the 2 m cube it contains: 1,208 m³.
    expect(await volume(">", 1207.9)).toEqual([HERE]);
    expect(await volume("<", 1208.1)).toEqual([HERE]);
    expect(await volume(">", 1208.1)).toEqual([]);
  });

  it("finds features named by objectid, parts too, and a class keeps only its own", async () => {
    const named = { objectids: [HERE, "epsq-test-roof", "no-such-feature"] };
    expect((await find(named)).sort()).toEqual([HERE, "epsq-test-roof"]);
    expect(await find({ ...named, className: "con:RoofSurface" })).toEqual(["epsq-test-roof"]);
  });

  it("counts up to as many features as one change may edit, and says when there are more", async () => {
    const walls = await findFeatures(
      tx,
      registry,
      { className: "con:WallSurface" },
      {
        limit: 1,
        offset: 0,
      },
    );
    expect(walls).toMatchObject({ total: MAX_OBJECTIDS, more: true });
    expect(walls.features).toHaveLength(1);
  });

  it("finds a class with its subclasses, and features below the top level by class or whole id", async () => {
    expect(await find({ className: "bldg:AbstractBuilding", text: HERE })).toEqual([HERE]);
    expect(await find({ className: "con:RoofSurface", text: "epsq-test-roof" })).toEqual([
      "epsq-test-roof",
    ]);
    // Without a class, its whole objectid names it alone; a class asks for that class only.
    expect(await find({ text: "epsq-test-roof" })).toEqual(["epsq-test-roof"]);
    expect(await find({ className: "bldg:Building", text: "epsq-test-roof" })).toEqual([]);
  });

  it("compares attributes as text, as numbers, and by a part of a property", async () => {
    const here = async (query: FeatureQuery) =>
      (await find({ ...query, text: HERE })).includes(HERE);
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
    const { attributes, sample } = await attributesOf(tx, registry, "bldg:AbstractBuilding");
    expect(sample).toBeUndefined();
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
    const names = await propertyNamesOf(tx, ["epsq-test-building", "no-such-feature"]);
    expect(names.get("epsq-test-building")?.has("bldg:function")).toBe(true);
    expect(names.get("epsq-test-building")?.has("bldg:roofType")).toBe(false);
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

  it("counts a building complete when every part has the property, and finds its parts", async () => {
    const registry = await loadRegistry(tx);
    // Two parts of the seeded building, as Berlin's data has them: roof types on the parts.
    await tx.query(`
      create temp table seed_parts on commit drop as
        select nextval('citydb.feature_seq') as id, 'epsq-test-part-' || n as objectid
          from generate_series(1, 2) n;
      insert into citydb.feature (id, objectclass_id, objectid, creation_date)
        select id, pg_temp.oc('bldg', 'BuildingPart'), objectid, now() from seed_parts;
      insert into citydb.property (id, feature_id, namespace_id, datatype_id, name, val_feature_id, val_relation_type)
        select nextval('citydb.property_seq'), building, pg_temp.ns('bldg'),
               pg_temp.dt('core', 'FeatureProperty'), 'buildingPart', p.id, 1
          from seed_ids, seed_parts p;
      insert into citydb.property (id, feature_id, namespace_id, datatype_id, name, val_string)
        select nextval('citydb.property_seq'), id, pg_temp.ns('bldg'), pg_temp.dt('core', 'Code'),
               'roofType', '3100' from seed_parts where objectid = 'epsq-test-part-1';
    `);
    const required = [{ class: "bldg:Building", properties: ["bldg:roofType"] }];
    const lacking = { className: BUILDING, limit: 10_000, where: { property: "bldg:roofType" } };
    const missing = async () =>
      (await countMissing(tx, registry, required, ["epsq-test-building"]))[0]?.missing;

    expect(await missing()).toBe(1);
    expect((await selectFeatures(tx, registry, lacking)).objectids).toContain("epsq-test-building");
    const around = await partsAround(tx, ["epsq-test-part-2"], ["bldg:buildingPart"]);
    expect(around.get("epsq-test-building")?.map((p) => [p.objectid, p.className, p.via])).toEqual([
      ["epsq-test-part-1", "bldg:BuildingPart", "bldg:buildingPart"],
      ["epsq-test-part-2", "bldg:BuildingPart", "bldg:buildingPart"],
    ]);
    expect(await partsAround(tx, ["epsq-test-part-2"], [])).toEqual(new Map());
    // A selection of the parts: asked of them through the building, which lacks it.
    const ofParts = () =>
      countMissing(tx, registry, required, ["epsq-test-part-1", "epsq-test-part-2"]);
    expect(await ofParts()).toEqual([
      {
        className: "bldg:BuildingPart",
        property: "bldg:roofType",
        features: 2,
        missing: 1,
        objectids: ["epsq-test-part-2"],
      },
    ]);

    await tx.query(`
      insert into citydb.property (id, feature_id, namespace_id, datatype_id, name, val_string)
        select nextval('citydb.property_seq'), id, pg_temp.ns('bldg'), pg_temp.dt('core', 'Code'),
               'roofType', '1000' from seed_parts where objectid = 'epsq-test-part-2';
    `);
    expect(await missing()).toBe(0);
    expect((await ofParts())[0]?.missing).toBe(0);
    expect((await selectFeatures(tx, registry, lacking)).objectids).not.toContain(
      "epsq-test-building",
    );
  });

  it("counts only the features named, when given", async () => {
    const registry = await loadRegistry(tx);
    const required = [{ class: "bldg:AbstractBuilding", properties: ["bldg:roofType"] }];
    const counts = await countMissing(tx, registry, required, ["epsq-test-building"]);
    expect(counts).toEqual([
      {
        className: BUILDING,
        property: "bldg:roofType",
        features: 1,
        missing: 1,
        objectids: ["epsq-test-building"],
      },
    ]);
    expect(await countMissing(tx, registry, required, [])).toEqual([]);
  });

  it("counts and selects features with a code outside the list the profile binds", async () => {
    const registry = await loadRegistry(tx);
    // Lists only this test registers: the seeded building's function, 9998, is in one of them.
    const without = "https://example.org/epsq-test/without-9998.xml";
    const with9998 = "https://example.org/epsq-test/with-9998.xml";
    for (const [url, code] of [
      [without, "1000"],
      [with9998, "9998"],
    ] as const) {
      await registerCodelist(tx, { url, type: "bldg:BuildingFunctionValue", entries: [{ code }] });
    }
    const counted = async (list: string) =>
      (await countOutsideLists(tx, { "bldg:function": list })).find(
        (c) => c.className === BUILDING,
      );
    const outside = await counted(without);
    expect(outside).toMatchObject({ property: "bldg:function", list: without });
    expect(outside?.outside).toBeGreaterThanOrEqual(1);
    const selected = await selectFeatures(tx, registry, {
      className: BUILDING,
      limit: 10_000,
      where: { property: "bldg:function", outside: without },
    });
    expect(selected.objectids).toContain("epsq-test-building");
    expect(selected.total).toBe(outside?.outside);

    const inside = await selectFeatures(tx, registry, {
      className: BUILDING,
      limit: 10_000,
      where: { property: "bldg:function", outside: with9998 },
    });
    expect(inside.objectids).not.toContain("epsq-test-building");
    // A code space of its own that is a registered list is what the code is judged by.
    await tx.query(
      `update citydb.property set val_codespace = $1
        where name = 'function' and feature_id = (select building from seed_ids)`,
      [with9998],
    );
    expect((await counted(without))?.outside).toBe((outside?.outside ?? 0) - 1);
  });
});
