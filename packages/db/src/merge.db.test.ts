/**
 * Merged features (ADR-0018) against a real 3DCityDB (the dev stack), in a transaction that is
 * rolled back. Skipped when no database is configured: run with `pnpm test:db`.
 */
import { collectCreations, collectEdits, groupOperations, type NewFeature } from "@epsq/core";
import { buildBuilding, mergeParts, type PartShape, readPart, toFootprint } from "@epsq/geometry";
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { writeCommit } from "./commit.ts";
import { containedSurfaces } from "./features.ts";
import { loadRegistry } from "./metadata.ts";
import { provChangeSets } from "./prov.ts";

const configured = process.env.PGHOST !== undefined;
const created = new Date("2026-12-07T10:00:00Z");
const merged = new Date("2026-12-07T11:00:00Z");
const CREATE = "00000000-0000-0000-0000-00000003e7e1";
const MERGE = "00000000-0000-0000-0000-00000003e7e2";
const PERSON = "00000000-0000-0000-0000-00000000ada0";
const BUILDING = "epsq-test-merge";
const WEST = "epsq-test-merge-west";
const EAST = "epsq-test-merge-east";

/** A flat-roofed block, 6 m high, from x0 to x1 (m east of the origin), 8 m deep. */
function block(objectid: string, x0: number, x1: number, className = "bldg:BuildingPart") {
  const [x, y] = [390000, 5820000];
  const footprint = toFootprint([
    [x + x0, y],
    [x + x1, y],
    [x + x1, y + 8],
    [x + x0, y + 8],
  ]);
  if (!footprint.ok) throw new Error("bad footprint");
  const built = buildBuilding({
    objectid,
    footprint: footprint.footprint,
    baseHeight: 34,
    eavesHeight: 6,
    lod: 2,
    roof: { type: "flat" },
  });
  if (!built.ok) throw new Error("bad building");
  return { ...built.feature, className };
}

/** A building of two parts meeting along x = 10. */
const building = (): NewFeature => ({
  objectid: BUILDING,
  className: "bldg:Building",
  geometries: [],
  children: [
    { property: "bldg:buildingPart", feature: block(WEST, 0, 10) },
    { property: "bldg:buildingPart", feature: block(EAST, 10, 20) },
  ],
});

describe.skipIf(!configured)("merging features on 3DCityDB", () => {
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
       values ($1, 'Add a building', 'validated', $3), ($2, 'Merge its parts', 'validated', $3)`,
      [CREATE, MERGE, PERSON],
    );
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  const commit = (
    changeSetId: string,
    now: Date,
    input: Partial<Parameters<typeof writeCommit>[2]>,
  ) =>
    writeCommit(tx, registry, {
      changeSetId,
      intent: "test",
      committer: { id: PERSON, name: "Ada Surveyor" },
      edits: new Map(),
      creations: [],
      reshapes: [],
      splits: [],
      merges: [],
      now,
      ...input,
    });
  const rows = async <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) =>
    (await tx.query<T>(sql, params)).rows;

  async function shapeOf(objectid: string, ids: readonly { objectid: string; id: number }[]) {
    const id = ids.find((c) => c.objectid === objectid)?.id;
    const part = readPart((await containedSurfaces(tx, Number(id))) ?? []);
    if (!part.ok) throw new Error(JSON.stringify(part.problems));
    return part.part;
  }

  function merging(part: PartShape, other: PartShape, objectid = WEST) {
    let n = 0;
    const result = mergeParts({
      objectid,
      className: "bldg:BuildingPart",
      part,
      merged: [other],
      eavesHeight: 6,
      roof: { type: "flat" },
      newId: () => `${BUILDING}-new-${++n}`,
    });
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    return result.feature;
  }

  it("continues one part over both footprints, ends the other and records where it went", async () => {
    const first = await commit(CREATE, created, { creations: [building()] });
    if (!first.ok) throw new Error(JSON.stringify(first.error));
    const feature = merging(await shapeOf(WEST, first.created), await shapeOf(EAST, first.created));
    const done = await commit(MERGE, merged, { merges: [{ feature, merged: [EAST] }] });
    if (!done.ok) throw new Error(JSON.stringify(done.error));

    expect(done.terminated).toContain(EAST);
    expect(done.terminated.filter((id) => id.startsWith(`${EAST}-`)).length).toBe(6);
    const parts = await rows<{ objectid: string }>(
      `select c.objectid
         from citydb.feature b
         join citydb.property p on p.feature_id = b.id and p.val_relation_type = 1
         join citydb.feature c on c.id = p.val_feature_id
        where b.objectid = $1 and b.termination_date is null`,
      [BUILDING],
    );
    expect(parts.map((p) => p.objectid)).toEqual([WEST]);
    const [area] = await rows<{ area: number }>(
      `select st_area(g.geometry) as area
         from citydb.feature f join citydb.geometry_data g on g.feature_id = f.id
        where f.objectid = $1 and f.termination_date is null`,
      [`${WEST}-ground-1`],
    );
    expect(area?.area).toBeCloseTo(160, 6);
    const ended = await rows<{ n: number }>(
      "select count(*)::int as n from citydb.feature where objectid like $1 and termination_date is null",
      [`${EAST}%`],
    );
    expect(ended[0]?.n).toBe(0);

    const lineage = await rows<{ objectid: string; derived_from: string }>(
      "select objectid, derived_from from epsq.feature_lineage where change_set_id = $1",
      [MERGE],
    );
    expect(lineage).toEqual([{ objectid: WEST, derived_from: EAST }]);
    const [prov] = await provChangeSets(tx, { objectid: EAST }).then((all) =>
      all.filter((c) => c.id === MERGE),
    );
    expect(prov?.changes.find((c) => c.objectid === WEST)?.derivedFrom).toEqual([EAST]);
  });

  it("moves a group to the continuing part and keeps the ended one at its last row", async () => {
    const group = groupOperations({
      objectid: "epsq-test-merge-group",
      name: "Both parts",
      members: [WEST, EAST],
    }).map((o) => ({ name: o.name, params: { ...o.params } }));
    const first = await commit(CREATE, created, {
      creations: [building(), ...collectCreations(group).values()],
      edits: collectEdits(group),
    });
    if (!first.ok) throw new Error(JSON.stringify(first.error));
    const feature = merging(await shapeOf(WEST, first.created), await shapeOf(EAST, first.created));
    const done = await commit(MERGE, merged, { merges: [{ feature, merged: [EAST] }] });
    if (!done.ok) throw new Error(JSON.stringify(done.error));

    expect(done.versions.map((v) => v.objectid)).toContain("epsq-test-merge-group");
    const members = await rows<{ objectid: string; current: boolean }>(
      `select m.objectid, m.termination_date is null as current
         from citydb.feature g
         join citydb.property p on p.feature_id = g.id and p.name = 'groupMember'
         join citydb.property r on r.parent_id = p.id and r.val_relation_type = 0
         join citydb.feature m on m.id = r.val_feature_id
        where g.objectid = $1 and g.termination_date is null order by p.id`,
      ["epsq-test-merge-group"],
    );
    expect(members).toEqual([
      { objectid: WEST, current: true },
      { objectid: EAST, current: false },
    ]);
  });

  it("refuses to merge a part with a feature outside its building", async () => {
    const other = block("epsq-test-merge-alone", 10, 20, "bldg:Building");
    const first = await commit(CREATE, created, {
      creations: [{ ...building(), children: building().children.slice(0, 1) }, other],
    });
    if (!first.ok) throw new Error(JSON.stringify(first.error));
    const feature = merging(
      await shapeOf(WEST, first.created),
      await shapeOf(other.objectid, first.created),
    );
    const done = await commit(MERGE, merged, {
      merges: [{ feature, merged: [other.objectid] }],
    });
    expect(done).toMatchObject({ ok: false, error: { code: "invalid-creation" } });
  });
});
