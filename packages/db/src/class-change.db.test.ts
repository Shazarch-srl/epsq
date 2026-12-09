import { type ChangeClassParams, classChange, featureObjectids } from "@epsq/core";
import { BUILDING_CLASS, buildBuildingPart, toFootprint } from "@epsq/geometry";
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { classChangeSource } from "./class-change.ts";
import { writeCommit } from "./commit.ts";
import { loadRegistry } from "./metadata.ts";

const CREATE = "00000000-0000-0000-0000-0000000c1a01";
const CHANGE = "00000000-0000-0000-0000-0000000c1a02";
// Its own person and ids: database tests run in parallel transactions.
const PERSON = "00000000-0000-0000-0000-0000000c1aa0";
const ROOT = "epsq-test-class-change";
const BRIDGE = `${ROOT}-bridge`;

function building() {
  const footprint = toFootprint([
    [390000, 5820000],
    [390012, 5820000],
    [390012, 5820008],
    [390000, 5820008],
  ]);
  if (!footprint.ok) throw new Error("Bad test footprint");
  const made = buildBuildingPart({
    objectid: ROOT,
    footprint: footprint.footprint,
    baseHeight: 34,
    eavesHeight: 40,
    roof: { type: "flat" },
  });
  if (!made.ok) throw new Error("Bad test building");
  return { ...made.feature, className: BUILDING_CLASS };
}

describe.skipIf(process.env.PGHOST === undefined)("class change in 3DCityDB", () => {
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
    await tx.query("insert into epsq.agent (id,kind,name) values ($1,'person','Cal Classer')", [
      PERSON,
    ]);
    await tx.query(
      "insert into epsq.change_set (id,intent,status,author_id) values ($1,'Create','validated',$3),($2,'Reclassify','validated',$3)",
      [CREATE, CHANGE, PERSON],
    );
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  function commit(changeSetId: string, input: Partial<Parameters<typeof writeCommit>[2]>) {
    return writeCommit(tx, registry, {
      changeSetId,
      intent: "Test",
      committer: { id: PERSON, name: "Cal Classer" },
      edits: new Map(),
      creations: [],
      reshapes: [],
      splits: [],
      merges: [],
      now: new Date(changeSetId === CREATE ? "2026-12-09T10:00:00Z" : "2026-12-09T11:00:00Z"),
      ...input,
    });
  }

  /** A building with a function and a name, committed; answers its version and tree. */
  async function created() {
    const feature = building();
    const written = await commit(CREATE, {
      creations: [feature],
      edits: new Map([
        [
          ROOT,
          new Map([
            ["bldg:function", [{ type: "core:Code", value: "31001_2000" }]],
            ["core:name", [{ type: "core:Code", value: "Lock keeper's bridge" }]],
          ]),
        ],
      ]),
    });
    if (!written.ok) throw new Error(JSON.stringify(written.error));
    const version = written.created.find((r) => r.objectid === ROOT)?.id;
    if (version === undefined) throw new Error("No building was written");
    return { version, feature };
  }

  const toBridge = (version: number, dropped = ["bldg:function"]): ChangeClassParams => ({
    objectid: ROOT,
    baseVersion: version,
    className: "brid:Bridge",
    newObjectid: BRIDGE,
    dropped,
  });

  it("reads what the version holds and what a bridge would drop", async () => {
    const { version } = await created();
    const source = await classChangeSource(tx, version);
    if (source === undefined) throw new Error("The building is not current");
    expect(source.className).toBe(BUILDING_CLASS);
    expect(source.contains).toEqual([{ property: "core:boundary", count: 6 }]);
    expect(classChange(registry, source, "brid:Bridge")).toEqual({
      ok: true,
      value: { dropped: ["bldg:function"] },
    });
  });

  it("ends the building and starts a bridge with its surfaces, name and lineage", async () => {
    const { version, feature } = await created();
    const written = await commit(CHANGE, { classChanges: [toBridge(version)] });
    if (!written.ok) throw new Error(JSON.stringify(written.error));
    expect(written.terminated).toEqual([ROOT]);
    const bridge = written.created.find((c) => c.objectid === BRIDGE)?.id;
    if (bridge === undefined) throw new Error("No bridge was written");

    const source = await classChangeSource(tx, bridge);
    expect(source).toMatchObject({ objectid: BRIDGE, className: "brid:Bridge" });
    expect(source?.properties).toContain("core:name");
    expect(source?.properties).not.toContain("bldg:function");
    const { rows: surfaces } = await tx.query<{ objectid: string }>(
      `select c.objectid from citydb.property p join citydb.feature c on c.id = p.val_feature_id
        where p.feature_id = $1 and p.val_relation_type = 1 order by c.objectid`,
      [bridge],
    );
    const before = featureObjectids(feature).filter((id) => id !== ROOT);
    expect(surfaces.map((s) => s.objectid)).toEqual([...before].sort());
    expect(await classChangeSource(tx, version)).toBeUndefined();
    const { rows: lineage } = await tx.query(
      "select objectid, derived_from from epsq.feature_lineage where change_set_id = $1",
      [CHANGE],
    );
    expect(lineage).toEqual([{ objectid: BRIDGE, derived_from: ROOT }]);
  }, 20_000);

  it("refuses a change that would drop other properties than it shows", async () => {
    const { version } = await created();
    const written = await commit(CHANGE, { classChanges: [toBridge(version, [])] });
    expect(written).toMatchObject({
      ok: false,
      error: { code: "invalid-creation", message: expect.stringContaining("bldg:function") },
    });
  });

  it("refuses a change prepared on a version that is no longer current", async () => {
    const { version } = await created();
    const written = await commit(CHANGE, { classChanges: [toBridge(version - 1)] });
    expect(written).toMatchObject({ ok: false, error: { code: "changed-meanwhile" } });
  });
});
