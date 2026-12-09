/**
 * Textures through validation (ADR-0025, decision 6), against the dev 3DCityDB in a transaction
 * that is rolled back: before a commit, the change set says which stored texture a new shape
 * would drop. Run with `pnpm test:db`.
 */
import { addFacadeImage, loadRegistry, transformBetween } from "@epsq/db";
import { buildBuilding, type Roof, toFootprint, type Vec3 } from "@epsq/geometry";
import { NO_PROFILE } from "@epsq/validation";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createEditing, type Editing } from "./editing.ts";
import { savepointTransact } from "./transaction.ts";

const configured = process.env.PGHOST !== undefined;
const PERSON = "Ada Surveyor";
const ID = "epsq-test-texture-check";
const SOUTH = `${ID}-wall-1`;
const THEME = "Facade photos";
const [X, Y, BASE, TOP] = [390000, 5820000, 34, 40];

/** A 12 × 8 m building whose south wall lies `south` m from Y. */
function building(south: number, roof: Roof): unknown {
  const footprint = toFootprint([
    [X, Y + south],
    [X + 12, Y + south],
    [X + 12, Y + 8],
    [X, Y + 8],
  ]);
  if (!footprint.ok) throw new Error("bad footprint");
  const built = buildBuilding({
    objectid: ID,
    footprint: footprint.footprint,
    baseHeight: BASE,
    eavesHeight: TOP - BASE,
    lod: 2,
    roof,
  });
  if (!built.ok) throw new Error("bad building");
  return { feature: built.feature };
}

describe.skipIf(!configured)("a texture a new shape drops", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;
  let editing: Editing;
  let source: string;

  beforeAll(() => {
    pool = new pg.Pool();
  });
  afterAll(() => pool?.end());
  beforeEach(async () => {
    tx = await pool.connect();
    await tx.query("begin");
    let ids = 0;
    let minutes = 0;
    editing = createEditing({
      registry: await loadRegistry(tx),
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      newId: () => `00000000-0000-0000-0000-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 9, 12, minutes++)),
    });
    source = must(await editing.createSource(PERSON, { kind: "manual", title: "test" })).id;
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  /** A validated change set of `operations`; committed when `commit` says so. */
  async function propose(operations: { name: string; params: unknown }[]) {
    const { id } = must(await editing.create(PERSON, "test")).changeSet;
    must(await editing.addSource(PERSON, id, source));
    must(await editing.appendAll(PERSON, id, operations));
    return { id, view: must(await editing.validate(PERSON, id)) };
  }
  const commit = async (operations: { name: string; params: unknown }[]) =>
    must(await editing.commit(PERSON, (await propose(operations)).id));

  /** The building, with a rectified image of its south wall laid as a texture. */
  async function textured() {
    await commit([{ name: "create-feature", params: building(0, { type: "flat" }) }]);
    // Top left, top right, bottom left, bottom right: the image's corners in that order.
    const corners: Vec3[] = [
      [X, Y, TOP],
      [X + 12, Y, TOP],
      [X, Y, BASE],
      [X + 12, Y, BASE],
    ];
    const image = await addFacadeImage(tx, {
      name: "South facade",
      surface: SOUTH,
      mediaType: "image/png",
      image: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
      width: 1200,
      height: 600,
      points: (await transformBetween(tx, corners, "database", 4978)).map((at, i) => ({
        image: [(i % 2) * 1200, Math.floor(i / 2) * 600],
        at,
      })),
      source: { kind: "derived", title: "South facade, rectified" },
      person: PERSON,
    });
    await commit([
      { name: "texture-surface", params: { objectid: SOUTH, theme: THEME, image: image.id } },
    ]);
  }
  const dropped = (view: { findings: readonly { ruleId: string; objectid?: string }[] }) =>
    view.findings.filter((f) => f.ruleId === "semantic.texture-dropped").map((f) => f.objectid);

  it("says nothing when the new roof leaves the textured wall in its plane", async () => {
    await textured();
    const { view } = await propose([
      { name: "reshape-feature", params: building(0, { type: "hip", ridgeHeight: 9 }) },
    ]);
    expect(dropped(view)).toEqual([]);
  });

  it("warns that a wall moved off its image's plane loses its texture", async () => {
    await textured();
    const { view } = await propose([
      { name: "reshape-feature", params: building(-1, { type: "flat" }) },
    ]);
    expect(dropped(view)).toEqual([SOUTH]);
    expect(view.findings.find((f) => f.ruleId === "semantic.texture-dropped")).toMatchObject({
      severity: "warning",
      details: { theme: THEME },
    });
  });
});

/** The editing API's value, or a thrown error. */
function must<T>(outcome: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
  return outcome.value;
}
