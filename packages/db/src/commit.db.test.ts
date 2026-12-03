/**
 * writeCommit against a real 3DCityDB (the dev stack). Every test runs in a transaction that
 * is rolled back, so the database is left as it was. Skipped when no database is configured:
 * run with `pnpm test:db`.
 */
import type { PropertyInput } from "@groma/core";
import type { Registry } from "@groma/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PROPERTY_COLUMNS, writeCommit } from "./commit.ts";
import { classesOf, getFeature } from "./features.ts";
import { featureHistory } from "./history.ts";
import { loadRegistry } from "./metadata.ts";

const configured = process.env.PGHOST !== undefined;
const now = new Date("2026-12-03T12:00:00Z");
const CHANGE_SET = "00000000-0000-0000-0000-00000000c0de";
const PERSON = "00000000-0000-0000-0000-00000000ada0";
const FUNCTION_LIST =
  "http://www.sig3d.org/codelists/standard/building/2.0/_AbstractBuilding_function.xml";

describe.skipIf(!configured)("writeCommit on 3DCityDB", () => {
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
    await seed(tx);
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  const edits = (values: readonly PropertyInput[], property = "bldg:function") =>
    new Map([["groma-test-building", new Map([[property, values]])]]);
  const commit = (
    e = edits([{ type: "core:Code", value: "1000", qualifiers: { codeSpace: FUNCTION_LIST } }]),
  ) =>
    writeCommit(tx, registry, {
      changeSetId: CHANGE_SET,
      intent: "Correct the function of the test building",
      committer: { id: PERSON, name: "Ada Surveyor" },
      edits: e,
      now,
    });
  const one = async <T>(sql: string, params: unknown[] = []): Promise<T> => {
    const { rows } = await tx.query(sql, params);
    return rows[0] as T;
  };

  it("copies PROPERTY columns as the live table has them", async () => {
    const { rows } = await tx.query<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_schema = 'citydb' and table_name = 'property'
          and column_name not in ('id', 'feature_id', 'parent_id')
        order by ordinal_position`,
    );
    expect(rows.map((r) => r.column_name)).toEqual([...PROPERTY_COLUMNS]);
  });

  it("writes a new version of the whole tree and terminates the old rows", async () => {
    const result = await commit();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.versions.map((v) => v.objectid).sort()).toEqual([
      "groma-test-building",
      "groma-test-roof",
    ]);

    const versions = await tx.query<{ objectid: string; current: boolean; reason: string }>(
      `select objectid, termination_date is null as current, reason_for_update as reason
         from citydb.feature where objectid like 'groma-test-%' order by objectid, id`,
    );
    expect(versions.rows).toEqual([
      { objectid: "groma-test-building", current: false, reason: "seeded" },
      {
        objectid: "groma-test-building",
        current: true,
        reason: "Correct the function of the test building",
      },
      { objectid: "groma-test-roof", current: false, reason: "seeded" },
      {
        objectid: "groma-test-roof",
        current: true,
        reason: "Correct the function of the test building",
      },
    ]);
  });

  it("fills the new rows' provenance from the change set", async () => {
    const result = await commit();
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const building = result.versions.find((v) => v.objectid === "groma-test-building");
    const row = await one<Record<string, unknown>>(
      `select updating_person, lineage, creation_date = $2 as created_now,
              last_modification_date = $2 as modified_now
         from citydb.feature where id = $1`,
      [building?.newId, now.toISOString()],
    );
    expect(row).toEqual({
      updating_person: "Ada Surveyor",
      lineage: `groma:change_set:${CHANGE_SET}`,
      created_now: true,
      modified_now: true,
    });
  });

  it("points the copy's references at the copied rows", async () => {
    const result = await commit();
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const id = (objectid: string) => result.versions.find((v) => v.objectid === objectid)?.newId;
    const refs = await one<Record<string, boolean>>(
      `select
         exists (select 1 from citydb.property where feature_id = $1 and name = 'boundary'
                   and val_feature_id = $2) as contains_new_roof,
         exists (select 1 from citydb.property p
                   join citydb.geometry_data g on g.id = p.val_geometry_id
                  where p.feature_id = $2 and g.feature_id = $2) as geometry_owned_by_new_roof,
         exists (select 1 from citydb.property p
                   join citydb.appearance a on a.id = p.val_appearance_id
                  where p.feature_id = $1 and a.feature_id = $1) as appearance_owned_by_new,
         exists (select 1 from citydb.surface_data_mapping m
                   join citydb.geometry_data g on g.id = m.geometry_data_id
                  where g.feature_id = $2) as texture_mapped_on_new_geometry,
         (select count(*) from citydb.property where feature_id = $1 and parent_id is not null) = 2
           as nested_properties_copied`,
      [id("groma-test-building"), id("groma-test-roof")],
    );
    expect(refs).toEqual({
      contains_new_roof: true,
      geometry_owned_by_new_roof: true,
      appearance_owned_by_new: true,
      texture_mapped_on_new_geometry: true,
      nested_properties_copied: true,
    });
  });

  it("applies edits to the new version only and reads back through the registry", async () => {
    const result = await commit();
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const building = result.versions.find((v) => v.objectid === "groma-test-building");
    if (building === undefined) throw new Error("no building version");
    const fn = (id: number) =>
      getFeature(tx, registry, id).then((f) =>
        f?.properties.filter((p) => p.name === "bldg:function"),
      );
    expect(await fn(building.newId)).toMatchObject([
      { value: "1000", definition: "residential building" },
    ]);
    expect(await fn(building.previousId)).toMatchObject([{ value: "9998" }]);
  });

  it("replaces nested values and removes a property when given no values", async () => {
    const result = await commit(
      new Map([
        [
          "groma-test-building",
          new Map<string, readonly PropertyInput[]>([
            [
              "con:height",
              [
                {
                  type: "con:Height",
                  children: [
                    {
                      name: "con:value",
                      type: "core:Measure",
                      value: 12.5,
                      qualifiers: { uom: "m" },
                    },
                  ],
                },
              ],
            ],
            ["bldg:function", []],
          ]),
        ],
      ]),
    );
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const building = result.versions.find((v) => v.objectid === "groma-test-building");
    const detail = await getFeature(tx, registry, building?.newId ?? 0);
    expect(detail?.properties.find((p) => p.name === "bldg:function")).toBeUndefined();
    const height = detail?.properties.filter((p) => p.name === "con:height");
    expect(height).toHaveLength(1);
    expect(height?.[0]?.children).toMatchObject([
      { name: "con:value", value: 12.5, qualifiers: [{ name: "uom", value: "m" }] },
    ]);
  });

  it("records each version in the ledger and commits the change set", async () => {
    await commit();
    const ledger = await one<{ changes: number; status: string }>(
      `select (select count(*)::int from groma.feature_change where change_set_id = $1) as changes,
              (select status from groma.change_set where id = $1) as status`,
      [CHANGE_SET],
    );
    expect(ledger).toEqual({ changes: 2, status: "committed" });
  });

  it("tells the history of a feature, current version first, with its change set", async () => {
    const { rows } = await tx.query<{ id: string }>(
      "insert into groma.source (kind, title) values ('survey', 'Roof survey') returning id::text",
    );
    await tx.query("update groma.change_set set status = 'draft' where id = $1", [CHANGE_SET]);
    await tx.query("insert into groma.change_set_source values ($1, $2)", [
      CHANGE_SET,
      rows[0]?.id,
    ]);
    await tx.query("update groma.change_set set status = 'validated' where id = $1", [CHANGE_SET]);
    await commit();

    const history = await featureHistory(tx, "groma-test-building");
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({
      reasonForUpdate: "Correct the function of the test building",
      changeSet: {
        id: CHANGE_SET,
        committedBy: "Ada Surveyor",
        committedAt: now.toISOString(),
        sources: [{ kind: "survey", title: "Roof survey" }],
      },
    });
    expect(history[0]?.terminationDate).toBeUndefined();
    expect(history[1]).toMatchObject({
      reasonForUpdate: "seeded",
      terminationDate: now.toISOString(),
    });
    expect(history[1]?.changeSet).toBeUndefined();
  });

  it("knows the class of current versions only", async () => {
    expect(await classesOf(tx, ["groma-test-building", "groma-test-nobody"])).toEqual(
      new Map([["groma-test-building", "bldg:Building"]]),
    );
  });

  it("refuses features that are not current", async () => {
    const result = await commit(new Map([["groma-test-nobody", new Map()]]));
    expect(result).toEqual({
      ok: false,
      error: { code: "not-current", objectids: ["groma-test-nobody"] },
    });
  });

  it("refuses an edit the schema does not allow, writing nothing", async () => {
    const result = await commit(edits([{ type: "core:Integer", value: 3 }]));
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid-edit", property: "bldg:function" },
    });
  });

  it("refuses a change set that is not validated", async () => {
    await tx.query("update groma.change_set set status = 'draft' where id = $1", [CHANGE_SET]);
    expect(await commit()).toEqual({ ok: false, error: { code: "not-validated" } });
  });
});

/**
 * A building containing a roof surface with a geometry and a texture, plus a code, a nested
 * height and an appearance; and a validated change set to commit.
 */
async function seed(tx: pg.PoolClient) {
  await tx.query("insert into groma.agent (id, kind, name) values ($1, 'person', 'Ada Surveyor')", [
    PERSON,
  ]);
  await tx.query(
    `insert into groma.change_set (id, intent, status, author_id)
     values ($1, 'Correct the function of the test building', 'validated', $2)`,
    [CHANGE_SET, PERSON],
  );
  await tx.query(`
    create temp table seed_ids on commit drop as select
      nextval('citydb.feature_seq') as building, nextval('citydb.feature_seq') as roof,
      nextval('citydb.geometry_data_seq') as geometry, nextval('citydb.appearance_seq') as appearance,
      nextval('citydb.surface_data_seq') as surface_data;
    create function pg_temp.ns(a text) returns int language sql as
      'select id from citydb.namespace where alias = a';
    create function pg_temp.dt(a text, t text) returns int language sql as
      'select d.id from citydb.datatype d join citydb.namespace n on n.id = d.namespace_id
        where n.alias = a and d.typename = t';
    create function pg_temp.oc(a text, c text) returns int language sql as
      'select o.id from citydb.objectclass o join citydb.namespace n on n.id = o.namespace_id
        where n.alias = a and o.classname = c';

    insert into citydb.feature (id, objectclass_id, objectid, reason_for_update, creation_date)
      select building, pg_temp.oc('bldg', 'Building'), 'groma-test-building', 'seeded', now() from seed_ids
      union all
      select roof, pg_temp.oc('con', 'RoofSurface'), 'groma-test-roof', 'seeded', now() from seed_ids;
    insert into citydb.geometry_data (id, geometry, geometry_properties, feature_id)
      select geometry, st_geomfromtext('POLYGON Z ((0 0 10, 10 0 10, 10 10 12, 0 0 10))',
             (select srid from citydb.database_srs)), '{"type": 5}', roof from seed_ids;
    insert into citydb.appearance (id, objectid, theme, is_global, feature_id)
      select appearance, 'groma-test-appearance', 'rgbTexture', 0, building from seed_ids;
    insert into citydb.surface_data (id, objectid, objectclass_id)
      select surface_data, 'groma-test-texture', pg_temp.oc('app', 'ParameterizedTexture') from seed_ids;
    insert into citydb.appear_to_surface_data (id, appearance_id, surface_data_id)
      select nextval('citydb.appear_to_surface_data_seq'), appearance, surface_data from seed_ids;
    insert into citydb.surface_data_mapping (surface_data_id, geometry_data_id, texture_mapping)
      select surface_data, geometry, '{"ring": [[0, 0], [1, 0], [1, 1], [0, 0]]}' from seed_ids;

    insert into citydb.property (id, feature_id, namespace_id, datatype_id, name, val_string)
      select nextval('citydb.property_seq'), building, pg_temp.ns('bldg'), pg_temp.dt('core', 'Code'),
             'function', '9998' from seed_ids;
    insert into citydb.property (id, feature_id, namespace_id, datatype_id, name, val_feature_id, val_relation_type)
      select nextval('citydb.property_seq'), building, pg_temp.ns('core'),
             pg_temp.dt('core', 'FeatureProperty'), 'boundary', roof, 1 from seed_ids;
    insert into citydb.property (id, feature_id, namespace_id, datatype_id, name, val_appearance_id)
      select nextval('citydb.property_seq'), building, pg_temp.ns('core'),
             pg_temp.dt('core', 'AppearanceProperty'), 'appearance', appearance from seed_ids;
    insert into citydb.property (id, feature_id, namespace_id, datatype_id, name, val_geometry_id, val_lod)
      select nextval('citydb.property_seq'), roof, pg_temp.ns('core'),
             pg_temp.dt('core', 'GeometryProperty'), 'lod2MultiSurface', geometry, '2' from seed_ids;

    create temp table seed_height on commit drop as
      select nextval('citydb.property_seq') as id, building from seed_ids;
    insert into citydb.property (id, feature_id, namespace_id, datatype_id, name)
      select id, building, pg_temp.ns('con'), pg_temp.dt('con', 'Height'), 'height' from seed_height;
    insert into citydb.property (id, feature_id, parent_id, namespace_id, datatype_id, name, val_double, val_uom)
      select nextval('citydb.property_seq'), building, id, pg_temp.ns('con'), pg_temp.dt('core', 'Measure'),
             'value', 8.55, 'm' from seed_height;
    insert into citydb.property (id, feature_id, parent_id, namespace_id, datatype_id, name, val_string)
      select nextval('citydb.property_seq'), building, id, pg_temp.ns('con'), pg_temp.dt('core', 'String'),
             'status', 'measured' from seed_height;
  `);
}
