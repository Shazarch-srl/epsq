import type { AddBuildingPartsParams, NewFeature } from "@epsq/core";
import {
  assembleBuilding,
  BUILDING_CLASS,
  BUILDING_PART_PROPERTY,
  buildBuildingPart,
  extendBuilding,
  toFootprint,
} from "@epsq/geometry";
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildingPartsSource } from "./building-parts.ts";
import { writeCommit } from "./commit.ts";
import { loadRegistry } from "./metadata.ts";

const CREATE = "00000000-0000-0000-0000-0000000b1d01";
const EXTEND = "00000000-0000-0000-0000-0000000b1d02";
// Its own person and ids: database tests run in parallel transactions, and these are long.
const PERSON = "00000000-0000-0000-0000-0000000b1da0";
const ROOT = "epsq-test-compound-building";
const WEST = `${ROOT}-west`;
const EAST = `${ROOT}-east`;
const NORTH = `${ROOT}-north`;

function block(objectid: string, dx: number, dy: number, w: number, d: number, h: number) {
  const x = 390000 + dx;
  const y = 5820000 + dy;
  const input = toFootprint([
    [x, y],
    [x + w, y],
    [x + w, y + d],
    [x, y + d],
  ]);
  if (!input.ok) throw new Error("Bad test footprint");
  const part = buildBuildingPart({
    objectid,
    footprint: input.footprint,
    baseHeight: 34,
    eavesHeight: h,
    roof: { type: "flat" },
  });
  if (!part.ok) throw new Error("Bad test part");
  return part.feature;
}

describe.skipIf(process.env.PGHOST === undefined)("building parts in 3DCityDB", () => {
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
    await tx.query("insert into epsq.agent (id,kind,name) values ($1,'person','Bea Builder')", [
      PERSON,
    ]);
    await tx.query(
      "insert into epsq.change_set (id,intent,status,author_id) values ($1,'Create','validated',$3),($2,'Extend','validated',$3)",
      [CREATE, EXTEND, PERSON],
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
      committer: { id: PERSON, name: "Bea Builder" },
      edits: new Map(),
      creations: [],
      reshapes: [],
      splits: [],
      merges: [],
      now: new Date(changeSetId === CREATE ? "2026-12-06T10:00:00Z" : "2026-12-06T11:00:00Z"),
      ...input,
    });
  }

  async function create(feature: NewFeature) {
    const written = await commit(CREATE, { creations: [feature] });
    if (!written.ok) throw new Error(JSON.stringify(written.error));
    const version = written.created.find((r) => r.objectid === ROOT)?.id;
    if (version === undefined) throw new Error("No building was written");
    return version;
  }

  async function proposed(
    version: number,
    ...parts: NewFeature[]
  ): Promise<AddBuildingPartsParams> {
    const source = await buildingPartsSource(tx, version);
    if (!source.ok) throw new Error(source.problem);
    const made = extendBuilding(source.snapshot, parts, true);
    if (!made.ok) throw new Error(made.problem);
    return { feature: made.feature, baseVersion: version, parts, virtual: true };
  }

  const partIds = async (version: number) => {
    const source = await buildingPartsSource(tx, version);
    if (!source.ok) throw new Error(source.problem);
    return source.snapshot.members.map(({ feature }) => feature.objectid);
  };

  it("moves an existing building envelope into its first part on the new version only", async () => {
    const original = block(ROOT, 0, 0, 10, 10, 10);
    const version = await create({ ...original, className: BUILDING_CLASS });
    const planned = await proposed(version, block(EAST, 10, 2, 5, 6, 6));
    const written = await commit(EXTEND, { buildingParts: [planned] });
    if (!written.ok) throw new Error(JSON.stringify(written.error));
    const latest = written.versions.find((r) => r.objectid === ROOT)?.newId;
    if (latest === undefined) throw new Error("No new building version");
    expect(await partIds(latest)).toEqual([`${EAST}-main`, EAST]);
    expect(written.versions.map((r) => r.objectid)).toContain(`${ROOT}-wall-2`);
    const owners = await tx.query<{ id: number }>(
      `select p.feature_id::int as id from citydb.property p join citydb.feature f on f.id = p.val_feature_id
        where f.objectid = $1 and f.termination_date is not null and p.name = 'boundary'`,
      [`${ROOT}-wall-2`],
    );
    expect(owners.rows).toEqual([{ id: version }]);
    expect((await buildingPartsSource(tx, version)).ok).toBe(false);
  }, 20_000);

  it("writes a newly composed building and later extends it without replacing the other parts", async () => {
    const initial = assembleBuilding(
      ROOT,
      [],
      [block(WEST, 0, 0, 10, 10, 10), block(EAST, 10, 0, 5, 10, 6)],
      true,
    );
    if (!initial.ok) throw new Error(initial.problem);
    const version = await create(initial.feature);
    expect(await partIds(version)).toEqual([WEST, EAST]);
    const planned = await proposed(version, block(NORTH, 0, 10, 7, 4, 6));
    const written = await commit(EXTEND, {
      buildingParts: [planned],
      edits: new Map([
        [NORTH, new Map([["core:name", [{ type: "core:Code", value: "North wing" }]]])],
      ]),
    });
    if (!written.ok) throw new Error(JSON.stringify(written.error));
    const latest = written.versions.find((r) => r.objectid === ROOT)?.newId;
    if (latest === undefined) throw new Error("No new building version");
    expect(await partIds(latest)).toEqual([WEST, EAST, NORTH]);
    expect(written.created.map((r) => r.objectid)).toContain(NORTH);
    expect(written.versions.map((r) => r.objectid)).toContain(EAST);
    expect(planned.feature.children.every((c) => c.property === BUILDING_PART_PROPERTY)).toBe(true);
    const names = await tx.query<{ val_string: string }>(
      `select p.val_string from citydb.property p join citydb.feature f on f.id = p.feature_id
        where f.objectid = $1 and p.name = 'name' and f.termination_date is null`,
      [NORTH],
    );
    expect(names.rows).toEqual([{ val_string: "North wing" }]);
  }, 20_000);

  it("refuses a stale building version before making copies", async () => {
    const original = block(ROOT, 0, 0, 10, 10, 10);
    const version = await create({ ...original, className: BUILDING_CLASS });
    const planned = await proposed(version, block(EAST, 10, 0, 5, 10, 6));
    const written = await commit(EXTEND, {
      buildingParts: [{ ...planned, baseVersion: version + 1 }],
    });
    expect(written).toEqual({ ok: false, error: { code: "changed-meanwhile" } });
    expect((await buildingPartsSource(tx, version)).ok).toBe(true);
  }, 20_000);
});
