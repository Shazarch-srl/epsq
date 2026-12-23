/**
 * Doors and windows a model adds to a wall, moves or removes through `propose`: in metres, or
 * read from a photo of the wall, written as the editor's opening tool writes them.
 */
import { OPENINGS } from "@epsq/core";
import {
  buildBuilding,
  type NewFeature,
  openingsOfTree,
  type Polygon,
  pendingShell,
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

/**
 * Deps over B1, with the `stored` shell; `prefix` keeps ids apart from those of an earlier call.
 */
function depsOf(
  drafted: ProposalDeps["drafted"] = [],
  prefix = "n",
  stored: Shell3 = shell,
): ProposalDeps {
  let ids = 0;
  return {
    drafted,
    photos: [],
    current: async (objectid: string) =>
      objectid === "B1" ? { id: 7, className: "bldg:Building" } : undefined,
    shell: async () => stored,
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

type Made = Awaited<ReturnType<typeof proposedOperations>>;

/** The operations made, as the draft the next call adds to holds them. */
function draftOf(made: Made): ProposalDeps["drafted"] {
  if (!made.ok) throw new Error(made.error);
  return made.value as ProposalDeps["drafted"];
}

/** The house as the last operation made reshapes it. */
function reshapedIn(made: Made): NewFeature {
  const params = draftOf(made).at(-1)?.params as { feature: NewFeature };
  return params.feature;
}

/** The kinds of the openings a proposal gives the house. */
const openingsIn = (made: Made) => openingsOfTree(reshapedIn(made))?.map((o) => o.kind);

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

  it("says which photo given with the request it read, and where it lies on the wall", async () => {
    const image = { mediaType: "image/jpeg", data: "AAAA" } as const;
    const given = ["side.jpg", "south.jpg"].map((name) => ({
      name,
      width: 1400,
      height: 1000,
      image,
    }));
    const inPhoto = [pixel([5, 1]), pixel([7, 1]), pixel([7, 3]), pixel([5, 3])];
    const asked = (item: object, photos = given) =>
      proposedOperations(
        { openings: [{ objectid: "B1", wall: south, ...item }] },
        { ...depsOf(), photos },
      );
    const seen = { add: [{ kind: "window", inPhoto }] };

    const made = await asked({ ...seen, photo: { ...photo, number: 2 } });
    expect(made.ok && made.value[0]?.photo).toMatchObject({
      photo: { name: "south.jpg" },
      wall: south,
      points: [
        { image: [100, 900], at: [X, Y, Z] },
        { image: [1300, 900], at: [X + 12, Y, Z] },
        { image: [1300, 300], at: [X + 12, Y, Z + 6] },
        { image: [100, 300], at: [X, Y, Z + 6] },
      ],
    });
    expect(made.ok && made.value[0]?.params).toMatchObject({
      generator: { inputs: { photo: { name: "south.jpg", points: photo.points } } },
    });

    expect(await asked({ ...seen, photo })).toEqual({
      ok: false,
      error: "openings[0]: photo.number says which photo this is: 1 for side.jpg, 2 for south.jpg.",
    });
    expect(await asked({ ...seen, photo: { ...photo, number: 1 } }, [])).toEqual({
      ok: false,
      error: "openings[0]: No photo came with the request: leave photo.number out.",
    });
    // A photo nothing was read from is no source of the draft.
    const inMetres = await asked({ add: [door], photo: { ...photo, number: 2 } });
    expect(draftOf(inMetres)[0]).not.toHaveProperty("photo");
  });

  it("keeps the openings the draft already gives the wall", async () => {
    const first = await proposedOperations(
      { openings: [{ objectid: "B1", wall: south, add: [door] }] },
      depsOf(),
    );
    const second = await proposedOperations(
      { openings: [{ objectid: "B1", wall: south, add: [{ ...door, offset: 6 }] }] },
      depsOf(draftOf(first), "m"),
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

  describe("the wall already has", () => {
    const window = { kind: "window", offset: 4, sill: 1, width: 1.2, height: 1.4 };
    /** The house once the door (epsq-n1) and the window (epsq-n2) are drafted. */
    const drafted = () =>
      proposedOperations(
        { openings: [{ objectid: "B1", wall: south, add: [door, window] }] },
        depsOf(),
      );
    /** The same house with both openings committed. */
    const committed = async () => pendingShell(shell, reshapedIn(await drafted()));
    const asked = async (item: object) =>
      proposedOperations(
        { openings: [{ objectid: "B1", wall: south, ...item }] },
        depsOf([], "m", await committed()),
      );

    it("are moved or resized by the measures given, keeping objectid, kind and the rest", async () => {
      const made = await asked({ change: [{ objectid: "epsq-n2", sill: 1.2 }] });
      expect(draftOf(made)[0]).toMatchObject({
        name: "reshape-feature",
        params: {
          generator: {
            tool: OPENINGS.tool,
            inputs: { wall: south, openings: [{ objectid: "epsq-n2", kind: "window", sill: 1.2 }] },
          },
        },
      });
      const standing = openingsOfTree(reshapedIn(made));
      expect(standing?.map((o) => o.objectid)).toEqual(["epsq-n1", "epsq-n2"]);
      const heights = standing?.[1]?.corners.map((c) => c[2] - Z) ?? [];
      expect(Math.min(...heights)).toBeCloseTo(1.2, 6);
      expect(Math.max(...heights)).toBeCloseTo(2.6, 6);
    });

    it("are moved to where a photo shows them", async () => {
      const inPhoto = [pixel([6, 1]), pixel([7, 1]), pixel([7, 2]), pixel([6, 2])];
      const made = await asked({ photo, change: [{ objectid: "epsq-n2", inPhoto }] });
      expect(draftOf(made)[0]?.params).toMatchObject({
        generator: {
          inputs: {
            openings: [{ objectid: "epsq-n2", kind: "window", offset: 6, sill: 1, width: 1 }],
          },
        },
      });
    });

    it("are removed, and the last committed one ends the LoD 3 shell", async () => {
      expect(openingsIn(await asked({ remove: ["epsq-n2"] }))).toEqual(["door"]);
      const none = await asked({ remove: ["epsq-n1", "epsq-n2"] });
      expect(draftOf(none)[0]).toMatchObject({
        name: "reshape-feature",
        params: { feature: { emptied: ["core:lod3Solid"] } },
      });
    });

    it("are changed in the draft that adds them, whose reshape goes with the last one", async () => {
      const open = draftOf(await drafted());
      const both = ["epsq-n1", "epsq-n2"];
      const taken = await proposedOperations(
        { openings: [{ objectid: "B1", wall: south, remove: both }] },
        depsOf(open, "m"),
      );
      expect(taken).toEqual({
        ok: true,
        value: [{ name: "revert-reshape", params: { objectid: "B1" } }],
      });
    });

    it("are named by the wall that has them, once, with something to change", async () => {
      const refusal = async (item: object) => {
        const made = await asked(item);
        return made.ok ? undefined : made.error;
      };
      expect(await refusal({ remove: ["epsq-n9"] })).toMatch(
        /^openings\[0\]: Wall .* has no opening epsq-n9; explain with walls: true lists/,
      );
      expect(await refusal({ change: [{ objectid: "epsq-n2" }] })).toBe(
        "openings[0]: change[0]: give the offset, sill, width or height that changes, or inPhoto.",
      );
      expect(
        await refusal({ change: [{ objectid: "epsq-n2", sill: 2 }], remove: ["epsq-n2"] }),
      ).toBe("openings[0]: change and remove name opening epsq-n2 more than once.");
      expect(await refusal({})).toBe(
        "openings[0]: Give at least one door or window to add, change or remove.",
      );
      // Moved over the door: the kernel refuses it, as it does in the editor.
      expect(await refusal({ change: [{ objectid: "epsq-n2", offset: 1.5 }] })).toMatch(/overlap/);
    });
  });
});
