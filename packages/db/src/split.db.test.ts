/**
 * Split features (ADR-0018) against a real 3DCityDB (the dev stack), in a transaction that is
 * rolled back. Skipped when no database is configured: run with `pnpm test:db`.
 */
import type { NewFeature, PropertyInput } from "@epsq/core";
import {
  buildBuilding,
  KEPT_BY_CONTINUING,
  readPart,
  splitPart,
  toFootprint,
} from "@epsq/geometry";
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { writeCommit } from "./commit.ts";
import { containedSurfaces } from "./features.ts";
import { loadRegistry } from "./metadata.ts";
import { provChangeSets } from "./prov.ts";

const configured = process.env.PGHOST !== undefined;
const created = new Date("2026-12-07T10:00:00Z");
const split = new Date("2026-12-07T11:00:00Z");
const CREATE = "00000000-0000-0000-0000-0000005b1171";
const SPLIT = "00000000-0000-0000-0000-0000005b1172";
const PERSON = "00000000-0000-0000-0000-00000000ada0";
const BUILDING = "groma-test-split";
const PART = "groma-test-split-part";
const PIECE = "groma-test-split-piece";

/** A building with one 20 × 10 m flat-roofed part, 6 m high. */
function building(): NewFeature {
  const [x, y] = [390000, 5820000];
  const footprint = toFootprint([
    [x, y],
    [x + 20, y],
    [x + 20, y + 10],
    [x, y + 10],
  ]);
  if (!footprint.ok) throw new Error("bad footprint");
  const built = buildBuilding({
    objectid: PART,
    footprint: footprint.footprint,
    baseHeight: 34,
    eavesHeight: 6,
    lod: 2,
    roof: { type: "flat" },
  });
  if (!built.ok) throw new Error("bad building");
  return {
    objectid: BUILDING,
    className: "bldg:Building",
    geometries: [],
    children: [
      {
        property: "bldg:buildingPart",
        feature: { ...built.feature, className: "bldg:BuildingPart" },
      },
    ],
  };
}

const code = (value: string): PropertyInput[] => [{ type: "core:Code", value }];
const reference: PropertyInput[] = [
  {
    type: "core:ExternalReference",
    children: [{ name: "core:targetResource", type: "core:URI", value: "urn:cadastre:4711" }],
  },
];

describe.skipIf(!configured)("splitting features on 3DCityDB", () => {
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
      "insert into groma.agent (id, kind, name) values ($1, 'person', 'Ada Surveyor')",
      [PERSON],
    );
    await tx.query(
      `insert into groma.change_set (id, intent, status, author_id)
       values ($1, 'Add a building', 'validated', $3), ($2, 'Split its part', 'validated', $3)`,
      [CREATE, SPLIT, PERSON],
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

  /** The part split at x = 15: the 15 m piece continues, the 5 m piece is new. */
  async function pieces() {
    const first = await commit(CREATE, created, {
      creations: [building()],
      edits: new Map([
        [
          PART,
          new Map([
            ["bldg:function", code("1000")],
            ["core:externalReference", reference],
          ]),
        ],
      ]),
    });
    if (!first.ok) throw new Error(JSON.stringify(first.error));
    const id = first.created.find((c) => c.objectid === PART)?.id;
    const part = readPart((await containedSurfaces(tx, Number(id))) ?? []);
    if (!part.ok) throw new Error(JSON.stringify(part.problems));
    let n = 0;
    const flat = { eavesHeight: 6, roof: { type: "flat" } } as const;
    const result = splitPart({
      objectid: PART,
      className: "bldg:BuildingPart",
      part: part.part,
      cut: [
        [390015, 5819998],
        [390015, 5820012],
      ],
      continuing: "left",
      roofs: { left: flat, right: flat },
      newObjectid: PIECE,
      newId: () => `${PIECE}-${++n}`,
    });
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    return result;
  }

  it("continues the part, adds the piece to its building and records where it came from", async () => {
    const { continuing, created: piece } = await pieces();
    const done = await commit(SPLIT, split, {
      splits: [{ feature: continuing, pieces: [piece], notInherited: [...KEPT_BY_CONTINUING] }],
    });
    if (!done.ok) throw new Error(JSON.stringify(done.error));
    expect(done.versions.map((v) => v.objectid)).toEqual(expect.arrayContaining([BUILDING, PART]));
    expect(done.created.map((c) => c.objectid)).toContain(PIECE);

    const parts = await rows<{ objectid: string }>(
      `select c.objectid
         from citydb.feature b
         join citydb.property p on p.feature_id = b.id and p.val_relation_type = 1
         join citydb.feature c on c.id = p.val_feature_id
        where b.objectid = $1 and b.termination_date is null
        order by c.objectid`,
      [BUILDING],
    );
    expect(parts.map((p) => p.objectid)).toEqual([PART, PIECE]);

    const attributes = await rows<{ objectid: string; name: string }>(
      `select f.objectid, p.name
         from citydb.feature f join citydb.property p on p.feature_id = f.id
        where f.objectid = any($1) and f.termination_date is null and p.parent_id is null
          and p.name in ('function', 'externalReference')
        order by f.objectid, p.name`,
      [[PART, PIECE]],
    );
    expect(attributes.map((a) => `${a.objectid} ${a.name}`)).toEqual([
      `${PART} externalReference`,
      `${PART} function`,
      `${PIECE} function`,
    ]);

    const lineage = await rows<{ objectid: string; derived_from: string }>(
      "select objectid, derived_from from groma.feature_lineage where change_set_id = $1",
      [SPLIT],
    );
    expect(lineage).toEqual([{ objectid: PIECE, derived_from: PART }]);
    const [prov] = await provChangeSets(tx, { objectid: PIECE });
    expect(prov?.changes.find((c) => c.objectid === PIECE)?.derivedFrom).toEqual([PART]);

    // The piece's area is 5 × 10 m: its ground surface says so.
    const [area] = await rows<{ area: number }>(
      `select st_area(g.geometry) as area
         from citydb.feature f join citydb.geometry_data g on g.feature_id = f.id
         join citydb.objectclass o on o.id = f.objectclass_id
        where f.objectid like $1 and o.classname = 'GroundSurface' and f.termination_date is null`,
      [`${PIECE}-%`],
    );
    expect(area?.area).toBeCloseTo(50, 6);
  });

  it("gives the piece edits made in the same change set, over what it inherits", async () => {
    const { continuing, created: piece } = await pieces();
    const done = await commit(SPLIT, split, {
      splits: [{ feature: continuing, pieces: [piece], notInherited: [...KEPT_BY_CONTINUING] }],
      edits: new Map([[PIECE, new Map([["bldg:function", code("2000")]])]]),
    });
    if (!done.ok) throw new Error(JSON.stringify(done.error));
    const values = await rows<{ objectid: string; v: string }>(
      `select f.objectid, p.val_string as v
         from citydb.feature f join citydb.property p on p.feature_id = f.id
        where f.objectid = any($1) and f.termination_date is null and p.name = 'function'
        order by f.objectid`,
      [[PART, PIECE]],
    );
    expect(values).toEqual([
      { objectid: PART, v: "1000" },
      { objectid: PIECE, v: "2000" },
    ]);
  });

  it("splits a building without parts into two buildings, the piece standing alone", async () => {
    const tree = building();
    const block = tree.children[0]?.feature;
    if (block === undefined) throw new Error("no part");
    const alone = { ...block, objectid: BUILDING, className: "bldg:Building" };
    const first = await commit(CREATE, created, { creations: [alone] });
    if (!first.ok) throw new Error(JSON.stringify(first.error));
    const id = first.created.find((c) => c.objectid === BUILDING)?.id;
    const part = readPart((await containedSurfaces(tx, Number(id))) ?? []);
    if (!part.ok) throw new Error(JSON.stringify(part.problems));
    let n = 0;
    const flat = { eavesHeight: 6, roof: { type: "flat" } } as const;
    const result = splitPart({
      objectid: BUILDING,
      className: "bldg:Building",
      part: part.part,
      cut: [
        [390015, 5819998],
        [390015, 5820012],
      ],
      continuing: "left",
      roofs: { left: flat, right: flat },
      newObjectid: PIECE,
      newId: () => `${PIECE}-${++n}`,
    });
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    const done = await commit(SPLIT, split, {
      splits: [{ feature: result.continuing, pieces: [result.created], notInherited: [] }],
    });
    if (!done.ok) throw new Error(JSON.stringify(done.error));
    const contained = await rows<{ n: number }>(
      `select count(*)::int as n from citydb.property p join citydb.feature f on f.id = p.val_feature_id
        where f.objectid = $1 and f.termination_date is null and p.val_relation_type = 1`,
      [PIECE],
    );
    expect(contained[0]?.n).toBe(0);
    expect(done.created.map((c) => c.objectid)).toContain(PIECE);
  });

  it("refuses a piece of another class than the feature it was cut from", async () => {
    const { continuing, created: piece } = await pieces();
    const other = await commit(SPLIT, split, {
      splits: [
        {
          feature: continuing,
          pieces: [{ ...piece, className: "bldg:Building" }],
          notInherited: [],
        },
      ],
    });
    expect(other).toMatchObject({ ok: false, error: { code: "invalid-creation" } });
  });
});
