/**
 * Doors and windows a model adds to a wall through `propose`: in metres, or read from a photo
 * of the wall, written as the editor's opening tool writes them.
 */
import { OPENINGS } from "@epsq/core";
import {
  buildBuilding,
  type NewFeature,
  openingsOfTree,
  type Polygon,
  type Shell3,
  toFootprint,
  type Vec2,
} from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { proposedOperations } from "./catalogue.ts";
import type { ProposalDeps } from "./kind.ts";

const [X, Y, Z] = [390000, 5820000, 34];

/** B1: a 12 × 8 m flat-roofed house, 6 m high, as the building tool makes it. */
const house = (() => {
  const footprint = toFootprint(
    (
      [
        [0, 0],
        [12, 0],
        [12, 8],
        [0, 8],
      ] as Vec2[]
    ).map(([x, y]): Vec2 => [X + x, Y + y]),
  );
  if (!footprint.ok) throw new Error("fixture footprint");
  const built = buildBuilding({
    objectid: "B1",
    footprint: footprint.footprint,
    baseHeight: Z,
    eavesHeight: 6,
    lod: 2,
    roof: { type: "flat" },
  });
  if (!built.ok) throw new Error("fixture building");
  return built.feature;
})();

const polygonsOf = (feature: NewFeature): Polygon[] =>
  feature.geometries.filter((g) => g.lod === "2").flatMap((g) => g.geometry.polygons);

/** The house's shell as the opening tool reads it: LoD 2 only, no openings yet. */
const shell: Shell3 = {
  solid: true,
  surfaces: house.children.map(({ feature }) => ({
    objectid: feature.objectid,
    className: feature.className,
    lod2: polygonsOf(feature),
    lod3: [],
    fillings: [],
  })),
};

/** Its wall facing south, 12 m wide, its left end seen from outside at the house's corner. */
const south = (() => {
  const wall = house.children.find(({ feature }) =>
    polygonsOf(feature).every((p) => p.exterior.every((q) => q[1] === Y)),
  );
  if (wall === undefined) throw new Error("fixture wall");
  return wall.feature.objectid;
})();

/** Deps over B1; `prefix` keeps ids apart from those of an earlier call. */
function depsOf(drafted: ProposalDeps["drafted"] = [], prefix = "n"): ProposalDeps {
  let ids = 0;
  return {
    drafted,
    current: async (objectid: string) =>
      objectid === "B1" ? { id: 7, className: "bldg:Building" } : undefined,
    shell: async () => shell,
    newId: () => `${prefix}${++ids}`,
  } as Partial<ProposalDeps> as ProposalDeps;
}

/** A photo taken square on: 100 px a metre, the wall's left end at the base at (100, 900). */
const pixel = ([u, v]: Vec2): Vec2 => [100 + 100 * u, 900 - 100 * v];
const photo = {
  points: (
    [
      [0, 0],
      [12, 0],
      [12, 6],
      [0, 6],
    ] as Vec2[]
  ).map((wall) => ({ wall, image: pixel(wall) })),
};

const door = { kind: "door", offset: 1, sill: 0, width: 1, height: 2.2 };

/** The kinds of the openings a proposal gives the house. */
function openingsIn(made: Awaited<ReturnType<typeof proposedOperations>>) {
  if (!made.ok) throw new Error(made.error);
  const params = made.value.at(-1)?.params as { feature: NewFeature };
  return openingsOfTree(params.feature)?.map((o) => o.kind);
}

describe("openings", () => {
  it("adds doors and windows to a wall in metres, as the opening tool records them", async () => {
    const window = { kind: "window", offset: 4, sill: 1, width: 1.2, height: 1.4 };
    const made = await proposedOperations(
      { openings: [{ objectid: "B1", wall: south, add: [door, window] }] },
      depsOf(),
    );
    expect(openingsIn(made)).toEqual(["door", "window"]);
    expect(made.ok && made.value[0]?.params).toMatchObject({
      generator: {
        tool: OPENINGS.tool,
        inputs: {
          wall: south,
          openings: [
            { objectid: "epsq-n1", ...door },
            { objectid: "epsq-n2", ...window },
          ],
        },
      },
    });
  });

  it("reads openings from a photo through the wall points matched in it", async () => {
    const inPhoto = (
      [
        [5, 1.5],
        [7, 1.5],
        [7, 3],
        [5, 3],
      ] as Vec2[]
    ).map(pixel);
    const made = await proposedOperations(
      {
        openings: [
          { objectid: "B1", wall: south, photo, add: [{ kind: "window", inPhoto }, door] },
        ],
      },
      depsOf(),
    );
    expect(made.ok && made.value[0]?.params).toMatchObject({
      generator: {
        inputs: {
          openings: [{ kind: "window", offset: 5, sill: 1.5, width: 2, height: 1.5 }, door],
          photo,
        },
      },
    });
  });

  it("keeps the openings the draft already gives the wall", async () => {
    const first = await proposedOperations(
      { openings: [{ objectid: "B1", wall: south, add: [door] }] },
      depsOf(),
    );
    if (!first.ok) throw new Error(first.error);
    const drafted = first.value.map((o) => ({ name: o.name, params: o.params as object }));
    const second = await proposedOperations(
      { openings: [{ objectid: "B1", wall: south, add: [{ ...door, offset: 6 }] }] },
      depsOf(drafted as ProposalDeps["drafted"], "m"),
    );
    expect(openingsIn(second)).toEqual(["door", "door"]);
  });

  it("says what to fix in an opening, a photo or a wall, naming the item", async () => {
    const asked = (item: object) => proposedOperations({ openings: [item] }, depsOf());
    const base = { objectid: "B1", wall: south };
    expect(await asked({ ...base, add: [{ ...door, kind: "gate" }] })).toEqual({
      ok: false,
      error: "openings[0]: add[0]: kind is window or door.",
    });
    expect(await asked({ ...base, add: [{ kind: "door", offset: 1 }] })).toEqual({
      ok: false,
      error: "openings[0]: add[0]: give offset, sill, width and height in metres, or inPhoto.",
    });
    const three = { points: photo.points.slice(0, 3) };
    const inPhoto = [pixel([1, 0]), pixel([2, 0]), pixel([2, 2]), pixel([1, 2])];
    expect(await asked({ ...base, photo: three, add: [{ kind: "door", inPhoto }] })).toEqual({
      ok: false,
      error:
        "openings[0]: photo: Match at least four points of the wall in the photo, such as its corners.",
    });
    expect(await asked({ ...base, add: [{ ...door, width: 30 }] })).toMatchObject({ ok: false });
    expect(await asked({ ...base, wall: "W9", add: [door] })).toMatchObject({ ok: false });
    expect(await asked({ objectid: "X9", wall: south, add: [door] })).toEqual({
      ok: false,
      error: "openings[0]: There is no current building or part X9.",
    });
  });
});
