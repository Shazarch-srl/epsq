/**
 * writeCommit against a real 3DCityDB (the dev stack). Every test runs in a transaction that
 * is rolled back, so the database is left as it was. Skipped when no database is configured:
 * run with `pnpm test:db`.
 */
import type { PropertyInput } from "@epsq/core";
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PROPERTY_COLUMNS, writeCommit } from "./commit.ts";
import { classesOf, getFeature } from "./features.ts";
import { featureHistory } from "./history.ts";
import { loadRegistry } from "./metadata.ts";
import { seedBuilding } from "./test-support.ts";
import { versioningHistory } from "./versioning.ts";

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
    await tx.query(
      "insert into epsq.agent (id, kind, name) values ($1, 'person', 'Ada Surveyor')",
      [PERSON],
    );
    await tx.query(
      `insert into epsq.change_set (id, intent, status, author_id)
       values ($1, 'Correct the function of the test building', 'validated', $2)`,
      [CHANGE_SET, PERSON],
    );
    await seedBuilding(tx);
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  const edits = (values: readonly PropertyInput[], property = "bldg:function") =>
    new Map([["epsq-test-building", new Map([[property, values]])]]);
  const commit = (
    e = edits([{ type: "core:Code", value: "1000", qualifiers: { codeSpace: FUNCTION_LIST } }]),
  ) =>
    writeCommit(tx, registry, {
      changeSetId: CHANGE_SET,
      intent: "Correct the function of the test building",
      committer: { id: PERSON, name: "Ada Surveyor" },
      edits: e,
      creations: [],
      reshapes: [],
      splits: [],
      merges: [],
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
      "epsq-test-building",
      "epsq-test-roof",
    ]);

    const versions = await tx.query<{ objectid: string; current: boolean; reason: string }>(
      `select objectid, termination_date is null as current, reason_for_update as reason
         from citydb.feature where objectid like 'epsq-test-%' order by objectid, id`,
    );
    expect(versions.rows).toEqual([
      { objectid: "epsq-test-building", current: false, reason: "seeded" },
      {
        objectid: "epsq-test-building",
        current: true,
        reason: "Correct the function of the test building",
      },
      { objectid: "epsq-test-roof", current: false, reason: "seeded" },
      {
        objectid: "epsq-test-roof",
        current: true,
        reason: "Correct the function of the test building",
      },
    ]);
  });

  it("fills the new rows' provenance from the change set", async () => {
    const result = await commit();
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const building = result.versions.find((v) => v.objectid === "epsq-test-building");
    const row = await one<Record<string, unknown>>(
      `select updating_person, lineage, creation_date = $2 as created_now,
              last_modification_date = $2 as modified_now
         from citydb.feature where id = $1`,
      [building?.newId, now.toISOString()],
    );
    expect(row).toEqual({
      updating_person: "Ada Surveyor",
      lineage: `epsq:change_set:${CHANGE_SET}`,
      created_now: true,
      modified_now: true,
    });
  });

  it("keeps the original's row order in the copy: a height before its value and status", async () => {
    const result = await commit();
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const order = async (featureId: number | undefined) =>
      (
        await tx.query<{ name: string }>(
          "select name from citydb.property where feature_id = $1 order by id",
          [featureId],
        )
      ).rows.map((r) => r.name);
    const building = result.versions.find((v) => v.objectid === "epsq-test-building");
    const original = (await order(building?.previousId)).filter((n) => n !== "function");
    expect((await order(building?.newId)).filter((n) => n !== "function")).toEqual(original);
    expect(original.slice(-3)).toEqual(["height", "value", "status"]);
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
      [id("epsq-test-building"), id("epsq-test-roof")],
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
    const building = result.versions.find((v) => v.objectid === "epsq-test-building");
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
          "epsq-test-building",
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
    const building = result.versions.find((v) => v.objectid === "epsq-test-building");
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
      `select (select count(*)::int from epsq.feature_change where change_set_id = $1) as changes,
              (select status from epsq.change_set where id = $1) as status`,
      [CHANGE_SET],
    );
    expect(ledger).toEqual({ changes: 2, status: "committed" });
  });

  it("gives the Versioning export the versions of top-level features and each commit", async () => {
    await commit();
    const { rows, commits } = await versioningHistory(tx);
    const versions = rows.filter((r) => r.objectid.startsWith("epsq-test-"));
    expect(versions).toHaveLength(2);
    expect(versions.find((r) => r.terminationDate === undefined)).toMatchObject({
      objectid: "epsq-test-building",
      creationDate: now.toISOString(),
    });
    const committed = commits.find((c) => c.id === CHANGE_SET);
    expect(committed?.committedAt).toBe(now.toISOString());
    // The roof is copied too, but only the building's rows are versions.
    expect(committed?.changes).toHaveLength(2);
    const ids = new Set(versions.map((v) => v.id));
    expect(
      committed?.changes.filter((c) => ids.has(c.previous ?? -1) && ids.has(c.next ?? -1)),
    ).toHaveLength(1);
  });

  it("tells the history of a feature, current version first, with its change set", async () => {
    const { rows } = await tx.query<{ id: string }>(
      "insert into epsq.source (kind, title) values ('survey', 'Roof survey') returning id::text",
    );
    await tx.query("update epsq.change_set set status = 'draft' where id = $1", [CHANGE_SET]);
    await tx.query("insert into epsq.change_set_source values ($1, $2)", [CHANGE_SET, rows[0]?.id]);
    // A set then a revert leaves only bldg:function edited on this feature.
    const operation = (seq: number, name: string, params: object) =>
      tx.query(
        "insert into epsq.operation (change_set_id, seq, name, params, agent_id) values ($1, $2, $3, $4, $5)",
        [CHANGE_SET, seq, name, params, PERSON],
      );
    const objectids = ["epsq-test-building"];
    const code = [{ type: "core:Code", value: "1000" }];
    await operation(1, "set-property", {
      objectids,
      property: "bldg:function",
      values: code,
      evidence: "p. 4",
    });
    await operation(2, "set-property", {
      objectids,
      property: "bldg:usage",
      values: code,
      evidence: "p. 5",
    });
    await operation(3, "revert-property", { objectids, property: "bldg:usage" });
    await tx.query("update epsq.change_set set status = 'validated' where id = $1", [CHANGE_SET]);
    await commit();

    const history = await featureHistory(tx, "epsq-test-building");
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({
      reasonForUpdate: "Correct the function of the test building",
      changeSet: {
        id: CHANGE_SET,
        committedBy: "Ada Surveyor",
        committedAt: now.toISOString(),
        sources: [{ kind: "survey", title: "Roof survey" }],
        properties: ["bldg:function"],
        evidence: { "bldg:function": "p. 4" },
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
    expect(await classesOf(tx, ["epsq-test-building", "epsq-test-nobody"])).toEqual(
      new Map([["epsq-test-building", "bldg:Building"]]),
    );
  });

  it("refuses features that are not current", async () => {
    const result = await commit(new Map([["epsq-test-nobody", new Map()]]));
    expect(result).toEqual({
      ok: false,
      error: { code: "not-current", objectids: ["epsq-test-nobody"] },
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
    await tx.query("update epsq.change_set set status = 'draft' where id = $1", [CHANGE_SET]);
    expect(await commit()).toEqual({ ok: false, error: { code: "not-validated" } });
  });
});
