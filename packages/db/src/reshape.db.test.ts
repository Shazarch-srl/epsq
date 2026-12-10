/**
 * Reshaped features (ADR-0017) against a real 3DCityDB (the dev stack), in a transaction that
 * is rolled back. Skipped when no database is configured: run with `pnpm test:db`.
 */
import type { NewFeature } from "@epsq/core";
import {
  buildBuilding,
  classifySurfaces,
  correctRoof,
  type ExistingSurface,
  readPart,
  toFootprint,
} from "@epsq/geometry";
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildingPartsSource } from "./building-parts.ts";
import { writeCommit } from "./commit.ts";
import { loadRegistry } from "./metadata.ts";
import { containedSurfaces, featureShell } from "./surfaces.ts";

const configured = process.env.PGHOST !== undefined;
const created = new Date("2026-12-06T10:00:00Z");
const corrected = new Date("2026-12-06T11:00:00Z");
const CREATE = "00000000-0000-0000-0000-0000000c0de1";
const RESHAPE = "00000000-0000-0000-0000-0000000c0de2";
const PERSON = "00000000-0000-0000-0000-00000000ada0";
const ID = "epsq-test-reshape";

/** A 12 × 8 m flat-roofed building, 6 m high. */
function flatBuilding(): NewFeature {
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

/** The building with a gable roof, its surfaces' identity by rule B. */
function gabled(building: NewFeature, surfaces: readonly ExistingSurface[]): NewFeature {
  const part = readPart(surfaces);
  if (!part.ok) throw new Error(JSON.stringify(part.problems));
  let n = 0;
  const result = correctRoof({
    objectid: building.objectid,
    className: building.className,
    part: part.part,
    eavesHeight: 6,
    roof: { type: "gable", ridgeHeight: 10 },
    newId: () => `${ID}-new-${++n}`,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.feature;
}

describe.skipIf(!configured)("reshaping features on 3DCityDB", () => {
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
       values ($1, 'Add a building', 'validated', $3), ($2, 'Correct its roof', 'validated', $3)`,
      [CREATE, RESHAPE, PERSON],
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

  /**
   * The building's LoD 2 again as LoD 1, a metre lower, as 3DBAG stores both: each surface's
   * polygons and the solid.
   */
  const addLod1 = (id: number) =>
    tx.query(
      `with src as (
         select p.feature_id, p.namespace_id, p.datatype_id, g.geometry,
                replace(p.name, 'lod2', 'lod1') as name
           from citydb.property p
           join citydb.geometry_data g on g.id = p.val_geometry_id
          where p.val_lod = '2' and (p.feature_id = $1 or p.feature_id in
                  (select val_feature_id from citydb.property where feature_id = $1 and val_relation_type = 1))),
       added as (
         insert into citydb.geometry_data (geometry, feature_id)
         select st_translate(geometry, 0, 0, -1), feature_id from src returning id, feature_id)
       insert into citydb.property (feature_id, namespace_id, datatype_id, name, val_geometry_id, val_lod)
       select a.feature_id, s.namespace_id, s.datatype_id, s.name, a.id, '1'
         from added a join src s using (feature_id)`,
      [id],
    );
  /** Geometry properties at `lod` in the building's tree, current or ended. */
  const atLod = async (lod: string, current: boolean) =>
    (
      await rows<{ n: number }>(
        `select count(*)::int as n from citydb.feature f
           join citydb.property p on p.feature_id = f.id and p.val_lod = $2 and p.val_geometry_id is not null
          where f.objectid like $1 and (f.termination_date is null) = $3`,
        [`${ID}%`, lod, current],
      )
    )[0]?.n;

  it("keeps the building, its ground and walls, ends the old roof and adds the new one", async () => {
    const building = flatBuilding();
    const first = await commit(CREATE, created, {
      creations: [building],
      edits: new Map([[ID, new Map([["bldg:function", [{ type: "core:Code", value: "1000" }]]])]]),
    });
    if (!first.ok) throw new Error(JSON.stringify(first.error));
    const id = first.created.find((c) => c.objectid === ID)?.id;
    const surfaces = await containedSurfaces(tx, Number(id));
    expect(surfaces?.map((s) => s.className).sort()).toEqual([
      "con:GroundSurface",
      "con:RoofSurface",
      ...Array(4).fill("con:WallSurface"),
    ]);
    const reshaped = gabled(building, surfaces ?? []);
    const second = await commit(RESHAPE, corrected, { reshapes: [reshaped] });
    if (!second.ok) throw new Error(JSON.stringify(second.error));

    const kept = [
      ID,
      `${ID}-ground-1`,
      `${ID}-wall-1`,
      `${ID}-wall-2`,
      `${ID}-wall-3`,
      `${ID}-wall-4`,
    ];
    expect(second.versions.map((v) => v.objectid).sort()).toEqual(kept.sort());
    expect(second.terminated).toEqual([`${ID}-roof-1`]);
    expect(second.created.map((c) => c.objectid)).toHaveLength(2);

    const changes = await rows<{ objectid: string; kind: string }>(
      "select objectid, kind from epsq.feature_change where change_set_id = $1 order by objectid",
      [RESHAPE],
    );
    expect(changes.filter((c) => c.kind === "modify")).toHaveLength(6);
    expect(changes.filter((c) => c.kind === "terminate").map((c) => c.objectid)).toEqual([
      `${ID}-roof-1`,
    ]);
    expect(changes.filter((c) => c.kind === "create")).toHaveLength(2);

    // The current tree: contained surfaces, their classes, the attribute kept.
    const current = await rows<{ objectid: string; class: string }>(
      `select c.objectid, o.classname as class
         from citydb.feature b
         join citydb.property p on p.feature_id = b.id and p.val_relation_type = 1
         join citydb.feature c on c.id = p.val_feature_id
         join citydb.objectclass o on o.id = c.objectclass_id
        where b.objectid = $1 and b.termination_date is null
        order by c.objectid`,
      [ID],
    );
    expect(current.filter((c) => c.class === "RoofSurface")).toHaveLength(2);
    expect(current.map((c) => c.objectid)).not.toContain(`${ID}-roof-1`);
    expect(current.filter((c) => kept.includes(c.objectid))).toHaveLength(5);
    const [attribute] = await rows<{ v: string }>(
      `select p.val_string as v from citydb.feature b join citydb.property p on p.feature_id = b.id
        where b.objectid = $1 and b.termination_date is null and p.name = 'function'`,
      [ID],
    );
    expect(attribute?.v).toBe("1000");

    // One solid of 7 polygons on the building; the envelope reaches the ridge.
    const [solid] = await rows<{ patches: number; zmax: number }>(
      `select st_numpatches(g.geometry) as patches, st_zmax(b.envelope) as zmax
         from citydb.feature b join citydb.geometry_data g on g.feature_id = b.id
        where b.objectid = $1 and b.termination_date is null`,
      [ID],
    );
    expect(solid?.patches).toBe(7);
    expect(solid?.zmax).toBeCloseTo(44, 6);

    expect(await containedSurfaces(tx, Number(id))).toBeUndefined();
    // Every earlier row is terminated, the old roof included, and nothing else changed on it.
    const old = await rows<{ objectid: string; ended: Date }>(
      `select objectid, termination_date as ended from citydb.feature
        where objectid like $1 and creation_date = $2`,
      [`${ID}%`, created.toISOString()],
    );
    expect(old).toHaveLength(7);
    expect(old.every((o) => new Date(o.ended).getTime() === corrected.getTime())).toBe(true);
  });

  it("reads a feature's surfaces at its highest LoD below 3, saying it has a lower one", async () => {
    const first = await commit(CREATE, created, { creations: [flatBuilding()] });
    if (!first.ok) throw new Error(JSON.stringify(first.error));
    const id = Number(first.created.find((c) => c.objectid === ID)?.id);
    await addLod1(id);
    const lowest = (surfaces: Awaited<ReturnType<typeof containedSurfaces>>) =>
      Math.min(...(surfaces ?? []).flatMap((s) => s.rings.flat().map((p) => p[2])));
    const both = await containedSurfaces(tx, id);
    expect(both?.map((s) => s.rings.length)).toEqual(Array(6).fill(1));
    expect(lowest(both)).toBeCloseTo(34, 6);
    expect(both?.every((s) => s.lowerLod === "1")).toBe(true);

    await tx.query(
      `delete from citydb.property p using citydb.property b
        where b.feature_id = $1 and p.feature_id = b.val_feature_id and p.name = 'lod2MultiSurface'`,
      [id],
    );
    const lod1 = await containedSurfaces(tx, id);
    expect(lowest(lod1)).toBeCloseTo(33, 6);
    expect(lod1?.some((s) => s.lowerLod !== undefined)).toBe(false);
  });

  it("ends the lower LoD when it corrects the roof; the earlier version keeps it", async () => {
    const building = flatBuilding();
    const first = await commit(CREATE, created, { creations: [building] });
    if (!first.ok) throw new Error(JSON.stringify(first.error));
    await addLod1(Number(first.created.find((c) => c.objectid === ID)?.id));
    const surfaces = await containedSurfaces(
      tx,
      Number(first.created.find((c) => c.objectid === ID)?.id),
    );
    const reshaped = gabled(building, surfaces ?? []);
    expect(reshaped.endsBelowLod).toBe("2");
    const second = await commit(RESHAPE, corrected, { reshapes: [reshaped] });
    if (!second.ok) throw new Error(JSON.stringify(second.error));

    expect(await atLod("1", true)).toBe(0);
    expect(await atLod("2", true)).toBe(8);
    // The solid and the six surfaces' LoD 1, on the versions the correction ended.
    expect(await atLod("1", false)).toBe(7);
  });

  it("gives a surface another class as a new surface, keeping the others and the solid", async () => {
    // As Berlin's data models bridges: every surface of the shell a wall.
    const building = flatBuilding();
    const ground = building.children.find((c) => c.feature.objectid === `${ID}-ground-1`);
    const wall = building.children.find((c) => c.feature.objectid === `${ID}-wall-1`);
    if (ground === undefined || wall === undefined) throw new Error("Bad test building");
    const walls = {
      ...building,
      children: building.children.map((c) => ({
        ...c,
        feature: { ...c.feature, className: wall.feature.className },
      })),
    };
    const first = await commit(CREATE, created, { creations: [walls] });
    if (!first.ok) throw new Error(JSON.stringify(first.error));
    const id = Number(first.created.find((c) => c.objectid === ID)?.id);
    const shell = await featureShell(tx, id);
    if (shell === undefined) throw new Error("No shell");
    expect(shell.surfaces.some((s) => s.recorded === true)).toBe(false);
    let n = 0;
    const classified = classifySurfaces({
      objectid: ID,
      className: building.className,
      shell,
      classes: new Map([[ground.feature.objectid, ground.feature.className]]),
      newId: () => `${ID}-new-${++n}`,
    });
    if (!classified.ok) throw new Error(JSON.stringify(classified.problems));
    const second = await commit(RESHAPE, corrected, { reshapes: [classified.feature] });
    if (!second.ok) throw new Error(JSON.stringify(second.error));

    expect(second.terminated).toEqual([ground.feature.objectid]);
    expect(second.created.map((c) => c.objectid)).toEqual([`${ID}-new-1`]);
    const [solid] = await rows<{ patches: number }>(
      `select st_numpatches(g.geometry) as patches
         from citydb.feature b join citydb.geometry_data g on g.feature_id = b.id
        where b.objectid = $1 and b.termination_date is null`,
      [ID],
    );
    expect(solid?.patches).toBe(6);
    const latest = second.versions.find((v) => v.objectid === ID)?.newId;
    expect(await buildingPartsSource(tx, registry, Number(latest))).toMatchObject({ ok: true });
  });

  it("refuses a reshape that changes the class", async () => {
    const building = flatBuilding();
    await commit(CREATE, created, { creations: [building] });
    const surfaces = building.children.map((c) => ({
      objectid: c.feature.objectid,
      className: c.feature.className,
      rings: c.feature.geometries.flatMap((g) => g.geometry.polygons.map((p) => p.exterior)),
    }));
    const renamed = { ...gabled(building, surfaces), className: "bldg:BuildingPart" };
    const refused = await commit(RESHAPE, corrected, { reshapes: [renamed] });
    expect(refused).toMatchObject({ ok: false, error: { code: "invalid-creation" } });
  });
});
