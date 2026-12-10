/**
 * Openings (ADR-0024) against a real 3DCityDB (the dev stack), in a transaction that is rolled
 * back: an LoD 3 shell beside the LoD 2 one, read back, moved and removed. Skipped when no
 * database is configured: run with `pnpm test:db`.
 */
import type { NewFeature } from "@epsq/core";
import {
  buildBuilding,
  correctRoof,
  type Opening,
  readOpenings,
  readPart,
  shapeOpenings,
  splitPart,
  standingOpenings,
  toFootprint,
} from "@epsq/geometry";
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { writeCommit } from "./commit.ts";
import { readGeometryTree } from "./geometry-tree.ts";
import { featureHistory } from "./history.ts";
import { readMeshes } from "./meshes.ts";
import { loadRegistry } from "./metadata.ts";
import { containedSurfaces, featureShell } from "./surfaces.ts";

const configured = process.env.PGHOST !== undefined;
const PERSON = "00000000-0000-0000-0000-00000000e1a0";
const SETS = [1, 2, 3, 4].map((i) => `00000000-0000-0000-0000-0000000e1d0${i}`);
const times = [10, 11, 12, 13].map((h) => new Date(`2026-12-08T${h}:00:00Z`));
const ID = "epsq-test-openings";
const SOUTH = `${ID}-wall-1`;

/** A 12 × 8 m flat-roofed building, 6 m high; its first wall faces south. */
function building(): NewFeature {
  const [x, y] = [390000, 5820000];
  const footprint = toFootprint([
    [x, y],
    [x + 12, y],
    [x + 12, y + 8],
    [x, y + 8],
  ]);
  if (!footprint.ok) throw new Error("bad footprint");
  const built = buildBuilding({
    objectid: ID,
    footprint: footprint.footprint,
    baseHeight: 34,
    eavesHeight: 6,
    lod: 2,
    roof: { type: "flat" },
  });
  if (!built.ok) throw new Error("bad building");
  return built.feature;
}

const window1: Opening = {
  objectid: `${ID}-window`,
  kind: "window",
  offset: 2,
  sill: 1,
  width: 1.2,
  height: 1.5,
};
const door: Opening = {
  objectid: `${ID}-door`,
  kind: "door",
  offset: 5,
  sill: 0,
  width: 1,
  height: 2.1,
};

describe.skipIf(!configured)("openings on 3DCityDB", () => {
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
    for (const id of SETS) {
      await tx.query(
        `insert into epsq.change_set (id, intent, status, author_id)
         values ($1, 'test', 'validated', $2)`,
        [id, PERSON],
      );
    }
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  const commit = (i: number, input: Partial<Parameters<typeof writeCommit>[2]>) =>
    writeCommit(tx, registry, {
      changeSetId: SETS[i] as string,
      intent: "test",
      committer: { id: PERSON, name: "Ada Surveyor" },
      edits: new Map(),
      creations: [],
      reshapes: [],
      splits: [],
      merges: [],
      now: times[i] as Date,
      ...input,
    });
  const currentId = async () => {
    const { rows } = await tx.query<{ id: string }>(
      "select id::text from citydb.feature where objectid = $1 and termination_date is null",
      [ID],
    );
    return Number(rows[0]?.id);
  };
  let n = 0;
  const newId = () => `${ID}-g${++n}`;
  const shape = async (openings: Opening[]) => {
    const shell = await featureShell(tx, await currentId());
    if (shell === undefined) throw new Error("no shell");
    const made = shapeOpenings({
      objectid: ID,
      className: "bldg:Building",
      shell,
      openings: new Map([[SOUTH, openings]]),
      newId,
    });
    if (!made.ok) throw new Error(JSON.stringify(made.problems));
    return made.feature;
  };
  const read = async () => {
    const shell = await featureShell(tx, await currentId());
    const openings = shell === undefined ? undefined : readOpenings(shell);
    if (openings?.ok !== true) throw new Error(JSON.stringify(openings));
    return openings.openings.get(SOUTH) ?? [];
  };
  /** What the reshaping tools read of the current building, with its openings as they stand. */
  const readCurrent = async () => {
    const id = await currentId();
    const shell = await featureShell(tx, id);
    const standing = shell === undefined ? undefined : standingOpenings(shell);
    if (standing?.ok !== true) throw new Error(JSON.stringify(standing));
    const part = readPart((await containedSurfaces(tx, id)) ?? [], {}, standing.openings);
    if (!part.ok) throw new Error(JSON.stringify(part.problems));
    return part.part;
  };
  const lods = async () =>
    (
      await tx.query<{ lod: string; n: number }>(
        `with recursive tree (id) as (
           select id from citydb.feature where objectid = $1 and termination_date is null
           union all
           select p.val_feature_id from tree t join citydb.property p on p.feature_id = t.id
            where p.val_relation_type = 1)
         select p.val_lod as lod, count(*)::int as n from tree t
           join citydb.property p on p.feature_id = t.id and p.val_geometry_id is not null
          group by 1 order by 1`,
        [ID],
      )
    ).rows;

  it("draws the wall around an opening in the 3D view, and the opening in it", async () => {
    await commit(0, { creations: [building()] });
    const placed = await commit(1, { reshapes: [await shape([window1])] });
    if (!placed.ok) throw new Error(JSON.stringify(placed.error));
    const batch = await readMeshes(tx, [389990, 5819990, 390022, 5820018], 50);
    const drawn = new Set([...batch.featureIndex].map((i) => batch.features[i]?.objectid));
    expect(drawn.has(SOUTH)).toBe(true);
    expect(drawn.has(window1.objectid)).toBe(true);
    // The building's solid, a copy of its surfaces, is still left out.
    expect(drawn.has(ID)).toBe(false);
  });

  it("adds an LoD 3 shell with openings, reads them back, moves one and removes them", async () => {
    const created = await commit(0, { creations: [building()] });
    if (!created.ok) throw new Error(JSON.stringify(created.error));
    expect(await read()).toEqual([]);

    const added = await commit(1, { reshapes: [await shape([door, window1])] });
    if (!added.ok) throw new Error(JSON.stringify(added.error));
    expect(added.created.map((c) => c.objectid).sort()).toEqual([door.objectid, window1.objectid]);
    // LoD 2 as it was, beside an LoD 3 shell: a solid, six surfaces and two openings.
    expect(await lods()).toEqual([
      { lod: "2", n: 7 },
      { lod: "3", n: 9 },
    ]);
    const back = await read();
    expect(back.map((o) => [o.objectid, o.kind, o.sill])).toEqual([
      [door.objectid, "door", 0],
      [window1.objectid, "window", 1],
    ]);
    for (const k of ["offset", "width", "height"] as const) {
      expect(back[1]?.[k]).toBeCloseTo(window1[k], 9);
    }
    // The reshaping tools read LoD 2, and know there is an LoD 3 shell to carry.
    const surfaces = await containedSurfaces(tx, await currentId());
    expect(surfaces?.every((s) => s.rings.length === 1)).toBe(true);
    const part = readPart(surfaces ?? []);
    expect(part.ok && part.part.lod3).toBe(true);
    // The opening rule finds nothing in what is stored.
    const tree = await readGeometryTree(tx, ID);
    const wall = tree?.children.find((c) => c.feature.objectid === SOUTH);
    expect(wall?.feature.children.map((c) => c.property)).toEqual([
      "con:fillingSurface",
      "con:fillingSurface",
    ]);

    // The history names what the change set put inside the building, by class.
    const classes = (list: readonly { className: string }[] | undefined) =>
      list?.map((f) => f.className);
    const [addedTo] = await featureHistory(tx, ID);
    expect(classes(addedTo?.changeSet?.added)).toEqual(["con:DoorSurface", "con:WindowSurface"]);
    expect(addedTo?.changeSet?.removed).toEqual([]);

    const moved = await commit(2, { reshapes: [await shape([door, { ...window1, offset: 8 }])] });
    if (!moved.ok) throw new Error(JSON.stringify(moved.error));
    expect(moved.created).toEqual([]);
    expect(moved.versions.map((v) => v.objectid)).toContain(window1.objectid);
    expect((await read())[1]?.offset).toBeCloseTo(8, 9);

    const removed = await commit(3, { reshapes: [await shape([])] });
    if (!removed.ok) throw new Error(JSON.stringify(removed.error));
    expect([...removed.terminated].sort()).toEqual([door.objectid, window1.objectid]);
    const [removedFrom] = await featureHistory(tx, ID);
    expect(classes(removedFrom?.changeSet?.removed)).toEqual([
      "con:DoorSurface",
      "con:WindowSurface",
    ]);
    expect(await lods()).toEqual([{ lod: "2", n: 7 }]);
    expect(await read()).toEqual([]);
  });

  it("carries the openings through a new roof and a split, committed and read back", async () => {
    const door8 = { ...door, offset: 8 };
    const created = await commit(0, { creations: [building()] });
    if (!created.ok) throw new Error(JSON.stringify(created.error));
    const added = await commit(1, { reshapes: [await shape([window1, door8])] });
    if (!added.ok) throw new Error(JSON.stringify(added.error));

    const roofed = correctRoof({
      objectid: ID,
      className: "bldg:Building",
      part: await readCurrent(),
      eavesHeight: 6,
      roof: { type: "gable", ridgeHeight: 9 },
      newId,
    });
    if (!roofed.ok) throw new Error(JSON.stringify(roofed.problems));
    const corrected = await commit(2, { reshapes: [roofed.feature] });
    if (!corrected.ok) throw new Error(JSON.stringify(corrected.error));
    expect([...corrected.terminated]).not.toContain(window1.objectid);
    const kept = await read();
    expect(kept.map((o) => [o.objectid, o.sill])).toEqual([
      [window1.objectid, 1],
      [door.objectid, 0],
    ]);
    expect(kept[1]?.offset).toBeCloseTo(8, 9);

    // Cut at 6 m: the window stays with the building, the door goes with the piece as a new one.
    const [x, y] = [390000, 5820000];
    const flat = { eavesHeight: 6, roof: { type: "flat" } } as const;
    const split = splitPart({
      objectid: ID,
      className: "bldg:Building",
      part: await readCurrent(),
      cut: [
        [x + 6, y - 1],
        [x + 6, y + 9],
      ],
      continuing: "left",
      roofs: { left: flat, right: flat },
      newObjectid: `${ID}-piece`,
      newId,
    });
    if (!split.ok) throw new Error(JSON.stringify(split.problems));
    const done = await commit(3, {
      splits: [{ feature: split.continuing, pieces: [split.created], notInherited: [] }],
    });
    if (!done.ok) throw new Error(JSON.stringify(done.error));
    expect(done.terminated).toContain(door.objectid);
    expect((await read()).map((o) => o.objectid)).toEqual([window1.objectid]);
    const { rows } = await tx.query<{ id: string }>(
      "select id::text from citydb.feature where objectid = $1 and termination_date is null",
      [`${ID}-piece`],
    );
    const pieceShell = await featureShell(tx, Number(rows[0]?.id));
    const pieceOpenings = pieceShell === undefined ? undefined : readOpenings(pieceShell);
    const doors = pieceOpenings?.ok === true ? [...pieceOpenings.openings.values()].flat() : [];
    expect(doors.map((o) => [o.kind, Math.round(o.offset * 1e6) / 1e6])).toEqual([["door", 2]]);
    expect(done.created.map((c) => c.objectid)).toContain(doors[0]?.objectid);
  });
});
