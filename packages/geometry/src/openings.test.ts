import { describe, expect, it } from "vitest";
import { buildBuilding } from "./building.ts";
import type { NewFeature } from "./feature-tree.ts";
import { toFootprint, type Vec2 } from "./footprint.ts";
import { mergeParts } from "./merge.ts";
import {
  inWall,
  type Opening,
  openingsOfTree,
  pendingShell,
  placeAround,
  rayInWall,
  readOpenings,
  rectangleBetween,
  repeatOpening,
  type Shell3,
  shapeOpenings,
  snapInWall,
  standingOpenings,
  type WallView,
  wallFrame,
  wallUnderRay,
  wallView,
  wallViewPoints,
} from "./openings.ts";
import { newellNormal, type Polygon, planarityDeviation, type Vec3 } from "./planarity.ts";
import berlin from "./roof-correction.fixture.json" with { type: "json" };
import { correctRoof, type ExistingSurface, type PartShape, readPart } from "./roof-correction.ts";
import { analyseShell } from "./shell.ts";
import { type PartSplit, splitPart } from "./split.ts";

const [X, Y, Z] = [390000, 5820000, 34];
const HOUSE = { objectid: "house", className: "bldg:Building" };

/** A 12 × 8 m flat-roofed house, 6 m high, as the building tool makes it. */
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
  if (!footprint.ok) throw new Error("footprint");
  const built = buildBuilding({
    objectid: "house",
    footprint: footprint.footprint,
    baseHeight: Z,
    eavesHeight: 6,
    lod: 2,
    roof: { type: "flat" },
  });
  if (!built.ok) throw new Error("building");
  return built.feature;
})();

const polygonsOf = (feature: NewFeature, lod: string): Polygon[] =>
  feature.geometries.filter((g) => g.lod === lod).flatMap((g) => g.geometry.polygons);

/** The shell the opening tool reads, from LoD 2 and LoD 3 trees of the same feature. */
function shellOf(lod2: NewFeature, lod3?: NewFeature): Shell3 {
  return {
    solid: lod2.geometries.some((g) => g.geometry.type === "Solid"),
    surfaces: lod2.children.map(({ feature }) => {
      const later = lod3?.children.find((c) => c.feature.objectid === feature.objectid)?.feature;
      return {
        objectid: feature.objectid,
        className: feature.className,
        lod2: polygonsOf(feature, "2"),
        lod3: later === undefined ? [] : polygonsOf(later, "3"),
        fillings: (later?.children ?? []).map(({ feature: f }) => ({
          objectid: f.objectid,
          className: f.className,
          polygons: polygonsOf(f, "3"),
        })),
      };
    }),
  };
}

/** The house's wall facing south, along y = Y. */
const south = (() => {
  const wall = house.children.find(({ feature }) =>
    polygonsOf(feature, "2").every((p) => p.exterior.every((q) => q[1] === Y)),
  );
  if (wall?.feature.className !== "con:WallSurface") throw new Error("no south wall");
  return wall.feature.objectid;
})();

function counter() {
  let n = 0;
  return () => `id-${++n}`;
}

const window1: Opening = {
  objectid: "w1",
  kind: "window",
  offset: 2,
  sill: 1,
  width: 1.2,
  height: 1.5,
};
const door: Opening = { objectid: "d1", kind: "door", offset: 5, sill: 0, width: 1, height: 2.1 };

function shaped(openings: Record<string, Opening[]>, shell = shellOf(house)) {
  const made = shapeOpenings({
    ...HOUSE,
    shell,
    openings: new Map(Object.entries(openings)),
    newId: counter(),
  });
  if (!made.ok) throw new Error(JSON.stringify(made.problems));
  return made;
}

const problems = (openings: Record<string, Opening[]>, shell = shellOf(house)) => {
  const made = shapeOpenings({
    ...HOUSE,
    shell,
    openings: new Map(Object.entries(openings)),
    newId: counter(),
  });
  return made.ok ? [] : made.problems.map((p) => p.code);
};

const sound = { holeEdges: 0, nonManifoldEdges: 0, components: 1, flipped: [] };
const soundness = (polygons: readonly Polygon[]) => {
  const { holeEdges, nonManifoldEdges, components, flipped } = analyseShell(polygons);
  return { holeEdges, nonManifoldEdges, components, flipped };
};

describe("wallFrame", () => {
  it("runs along the wall to the right seen from outside, up it and outwards", () => {
    const wall = house.children.find((c) => c.feature.objectid === south)?.feature;
    const framed = wallFrame({
      objectid: south,
      className: "con:WallSurface",
      lod2: polygonsOf(wall as NewFeature, "2"),
    });
    if (!framed.ok) throw new Error("frame");
    const { frame } = framed;
    expect(frame.x[0]).toBeCloseTo(1);
    expect(frame.y[2]).toBeCloseTo(1);
    expect(frame.normal[1]).toBeCloseTo(-1);
    expect(frame.width).toBeCloseTo(12);
    expect(frame.height).toBeCloseTo(6);
    expect(inWall(frame, [X + 3, Y, Z + 2]).at.map((v) => Number(v.toFixed(9)))).toEqual([3, 2]);
  });

  it("takes no openings in a roof or a wall of two polygons", () => {
    const roof = house.children.find((c) => c.feature.className === "con:RoofSurface")?.feature;
    const lod2 = polygonsOf(roof as NewFeature, "2");
    expect(wallFrame({ objectid: "r", className: "con:WallSurface", lod2 }).ok).toBe(false);
    const wall = polygonsOf(house.children[1]?.feature as NewFeature, "2");
    expect(
      wallFrame({ objectid: "w", className: "con:WallSurface", lod2: [...wall, ...wall] }).ok,
    ).toBe(false);
  });
});

describe("shapeOpenings", () => {
  it("copies the shell to LoD 3 with a window sealing a hole in its wall, LoD 2 untouched", () => {
    const { feature } = shaped({ [south]: [window1] });
    expect(feature.geometries.map((g) => g.property)).toEqual(["core:lod3Solid"]);
    expect(feature.children.map((c) => c.feature.objectid)).toEqual(
      house.children.map((c) => c.feature.objectid),
    );
    for (const { feature: s } of feature.children) {
      expect(s.geometries.map((g) => g.property)).toEqual(["core:lod3MultiSurface"]);
    }
    const wall = feature.children.find((c) => c.feature.objectid === south)?.feature as NewFeature;
    const [polygon] = polygonsOf(wall, "3");
    expect(polygon?.interiors).toHaveLength(1);
    expect(wall.children).toEqual([
      expect.objectContaining({
        property: "con:fillingSurface",
        feature: expect.objectContaining({ objectid: "w1", className: "con:WindowSurface" }),
      }),
    ]);
    const glass = polygonsOf(wall.children[0]?.feature as NewFeature, "3")[0] as Polygon;
    // The window faces out of the wall, as the wall does.
    const [n, m] = [newellNormal(glass.exterior), newellNormal((polygon as Polygon).exterior)];
    expect(n[1] < 0 && m[1] < 0).toBe(true);
    expect(planarityDeviation(polygon as Polygon)).toBeLessThan(1e-9);
    const solid = polygonsOf(feature, "3");
    expect(solid).toHaveLength(7);
    expect(soundness(solid)).toEqual(sound);
    expect(analyseShell(solid).volume).toBeCloseTo(12 * 8 * 6, 6);
  });

  it("cuts a door standing on the base as a notch and gives the ground its corners", () => {
    const { feature } = shaped({ [south]: [door, window1] });
    const wall = feature.children.find((c) => c.feature.objectid === south)?.feature as NewFeature;
    const [polygon] = polygonsOf(wall, "3");
    expect(polygon?.interiors).toHaveLength(1);
    expect(polygon?.exterior).toHaveLength(4 + 4 + 1);
    const ground = feature.children.find((c) => c.feature.className === "con:GroundSurface");
    expect(polygonsOf(ground?.feature as NewFeature, "3")[0]?.exterior).toHaveLength(4 + 2 + 1);
    expect(wall.children.map((c) => c.feature.className)).toEqual([
      "con:DoorSurface",
      "con:WindowSurface",
    ]);
    const solid = polygonsOf(feature, "3");
    expect(soundness(solid)).toEqual(sound);
    expect(analyseShell(solid).volume).toBeCloseTo(12 * 8 * 6, 6);
  });

  it("reads back what it made, and moving an opening keeps its objectid", () => {
    const first = shaped({ [south]: [door, window1] });
    const read = readOpenings(shellOf(house, first.feature));
    if (!read.ok) throw new Error(JSON.stringify(read.problems));
    const back = read.openings.get(south) ?? [];
    expect(back.map((o) => o.objectid)).toEqual(["d1", "w1"]);
    for (const [i, o] of [door, window1].entries()) {
      for (const k of ["offset", "sill", "width", "height"] as const) {
        expect(back[i]?.[k]).toBeCloseTo(o[k], 9);
      }
      expect(back[i]?.kind).toBe(o.kind);
    }
    const moved = shaped(
      { [south]: [door, { ...window1, offset: 8 }] },
      shellOf(house, first.feature),
    );
    const again = readOpenings(shellOf(house, moved.feature));
    expect(again.ok && again.openings.get(south)?.[1]?.offset).toBeCloseTo(8, 9);
  });

  it("ends the openings left out", () => {
    const first = shaped({ [south]: [door, window1] });
    const removed = shaped({ [south]: [door] }, shellOf(house, first.feature));
    const wallOf = (f: NewFeature) => f.children.find((c) => c.feature.objectid === south)?.feature;
    expect(wallOf(removed.feature)?.children.map((c) => c.feature.objectid)).toEqual(["d1"]);
    expect(wallOf(removed.feature)?.emptied).toBeUndefined();
    // The wall's last opening ends with the property emptied, as no child is listed under it.
    const other = shaped({ [south]: [window1] }, shellOf(house, first.feature)).feature;
    const ground = other.children.find((c) => c.feature.className === "con:GroundSurface");
    expect(ground?.feature.emptied).toBeUndefined();
    const east = house.children.find(
      (c) => c.feature.className === "con:WallSurface" && c.feature.objectid !== south,
    )?.feature.objectid as string;
    const moved = shaped(
      { [south]: [], [east]: [{ ...window1, objectid: "w2" }] },
      shellOf(house, first.feature),
    ).feature;
    expect(wallOf(moved)?.children).toEqual([]);
    expect(wallOf(moved)?.emptied).toEqual(["con:fillingSurface"]);
    // With no opening left, the LoD 3 shell ends: it exists to hold them.
    const none = shaped({}, shellOf(house, first.feature)).feature;
    expect(none.geometries).toEqual([]);
    expect(none.emptied).toEqual(["core:lod3Solid"]);
    expect(wallOf(none)?.emptied).toEqual(["core:lod3MultiSurface", "con:fillingSurface"]);
    expect(none.children.every((c) => c.feature.geometries.length === 0)).toBe(true);
  });

  it("keeps openings inside the wall, apart from each other and off the base", () => {
    expect(problems({ [south]: [{ ...window1, offset: 11 }] })).toEqual(["outside"]);
    expect(problems({ [south]: [{ ...window1, sill: 4.995 }] })).toEqual(["outside"]);
    expect(problems({ [south]: [window1, { ...window1, objectid: "w2", offset: 3 }] })).toEqual([
      "overlap",
    ]);
    // Touching openings would share an edge between two holes.
    expect(problems({ [south]: [window1, { ...window1, objectid: "w2", offset: 3.2 }] })).toEqual([
      "overlap",
    ]);
    expect(problems({ [south]: [{ ...window1, sill: 0.005 }] })).toEqual(["base"]);
    expect(problems({ [south]: [{ ...door, offset: 0 }] })).toEqual(["base"]);
    expect(problems({ [south]: [{ ...window1, width: 0 }] })).toEqual(["size"]);
    expect(problems({ nowhere: [window1] })).toEqual(["wall"]);
  });

  it("keeps an opening in its wall", () => {
    const first = shaped({ [south]: [window1] });
    const east = house.children.find(
      (c) => c.feature.className === "con:WallSurface" && c.feature.objectid !== south,
    )?.feature.objectid as string;
    expect(problems({ [east]: [window1] }, shellOf(house, first.feature))).toEqual(["other-wall"]);
  });
});

describe("readOpenings", () => {
  it("has none before the first", () => {
    const read = readOpenings(shellOf(house));
    expect(read.ok && read.openings.size).toBe(0);
  });

  it("refuses an LoD 3 shell with more detail than LoD 2", () => {
    const shell = shellOf(house, shaped({ [south]: [window1] }).feature);
    const [first, ...rest] = shell.surfaces;
    const detailed = {
      ...shell,
      surfaces: [{ ...first, lod3: [...(first?.lod3 ?? []), ...(first?.lod3 ?? [])] }, ...rest],
    } as Shell3;
    const read = readOpenings(detailed);
    expect(read.ok ? [] : read.problems.map((p) => p.code)).toEqual(["lod3"]);
  });
});

describe("on Berlin's part DEBE3DHRvSUoxIfN", () => {
  const surfaces = (
    berlin as unknown as { objectid: string; className: string; rings: number[][][] }[]
  ).map((s) => ({
    objectid: s.objectid,
    className: s.className,
    lod2: s.rings.map((r) => ({ exterior: r as unknown as Polygon["exterior"] })),
    lod3: [],
    fillings: [],
  }));
  const shell: Shell3 = { solid: true, surfaces };

  it("puts a window in a wall and a door at its base, its LoD 3 shell as sound as LoD 2", () => {
    const wall = surfaces.find((s) => {
      const framed = wallFrame(s);
      return framed.ok && framed.frame.width > 6 && framed.frame.height > 10;
    });
    if (wall === undefined) throw new Error("no wide wall");
    const made = shapeOpenings({
      objectid: "DEBE3DHRvSUoxIfN",
      className: "bldg:BuildingPart",
      shell,
      openings: new Map([[wall.objectid, [window1, door]]]),
      newId: counter(),
    });
    if (!made.ok) throw new Error(JSON.stringify(made.problems));
    const lod2 = soundness(surfaces.flatMap((s) => s.lod2));
    expect(soundness(polygonsOf(made.feature, "3"))).toEqual(lod2);
  });
});

describe("placing in the view", () => {
  // The view's coordinates as a conformal map would give them: scaled, as UTM's are.
  const K = 1.0004;
  const viewsOf = (shell: Shell3): Map<string, WallView> =>
    new Map(
      shell.surfaces.flatMap((s) => {
        const framed = wallFrame(s);
        if (!framed.ok) return [];
        const points = wallViewPoints(framed.frame).map(([x, y, z]): Vec3 => [x * K, y * K, z * K]);
        return [[s.objectid, wallView(framed.frame, points)] as const];
      }),
    );
  const ray = ([x, y, z]: Vec3, direction: Vec3) => ({
    origin: [x * K, y * K, z * K] as Vec3,
    direction,
  });

  it("finds the wall whose outside a line of sight meets, and where in it", () => {
    const found = wallUnderRay(viewsOf(shellOf(house)), ray([X + 3, Y - 20, Z + 2], [0, 1, 0]));
    expect(found?.wall).toBe(south);
    expect(found?.at.map((v) => Number(v.toFixed(6)))).toEqual([3, 2]);
    expect(found?.distance).toBeCloseTo(20 * K, 6);
  });

  it("finds no wall seen from inside, or beside the walls", () => {
    const views = viewsOf(shellOf(house));
    expect(wallUnderRay(views, ray([X + 3, Y + 1, Z + 2], [0, -1, 0]))).toBeUndefined();
    expect(wallUnderRay(views, ray([X + 100, Y - 20, Z + 2], [0, 1, 0]))).toBeUndefined();
  });

  it("meets a wall's plane only ahead, and not along it", () => {
    const view = viewsOf(shellOf(house)).get(south);
    if (view === undefined) throw new Error("no south wall");
    expect(rayInWall(view, ray([X + 3, Y - 20, Z + 2], [0, -1, 0]))).toBeUndefined();
    expect(rayInWall(view, ray([X + 3, Y - 20, Z + 2], [1, 0, 0]))).toBeUndefined();
    // Seen from inside, the plane is still there: the second corner may be put from any side.
    expect(rayInWall(view, ray([X + 3, Y + 1, Z + 2], [0, -1, 0]))?.at[0]).toBeCloseTo(3, 6);
  });

  it("snaps to the wall's ends and base and to other openings, else to the centimetre", () => {
    const frame = { width: 12, height: 6 };
    expect(snapInWall([2.04, 0.07], frame, [window1], 0.1)).toEqual({
      at: [2, 0],
      snapped: [true, true],
    });
    expect(snapInWall([5.123, 2.5049], frame, [window1], 0.1)).toEqual({
      at: [5.12, 2.5],
      snapped: [false, true],
    });
  });

  it("takes a rectangle from two corners, either way round, standing on the base below it", () => {
    expect(rectangleBetween([3, 2.5], [2, 1])).toEqual({
      offset: 2,
      sill: 1,
      width: 1,
      height: 1.5,
    });
    expect(rectangleBetween([5, -0.1], [6, 2])).toEqual({
      offset: 5,
      sill: 0,
      width: 1,
      height: 2,
    });
  });

  it("puts an opening of a known size around the pointer, lined up with the others", () => {
    const frame = { width: 12, height: 6 };
    const size = { width: 1.2, height: 1.5 };
    const free = placeAround([7.034, 3.5], size, frame, [window1], 0.1);
    expect(free).toEqual({ offset: 6.43, sill: 2.75 });
    const beside = placeAround([3.84, 1.8], size, frame, [window1], 0.1);
    expect(beside.offset).toBeCloseTo(3.2, 9);
    expect(beside.sill).toBeCloseTo(1, 9);
    const low = placeAround([8, 0.9], { width: 1, height: 2.1 }, frame, [window1], 0.1);
    expect(low).toEqual({ offset: 7.5, sill: 0 });
  });

  it("repeats an opening across and up the wall, each copy its own", () => {
    const grid = repeatOpening(
      window1,
      { count: 3, every: 2.5 },
      { count: 2, every: 3 },
      counter(),
    );
    expect(grid.map((o) => [o.objectid, o.offset, o.sill])).toEqual([
      ["w1", 2, 1],
      ["id-1", 4.5, 1],
      ["id-2", 7, 1],
      ["id-3", 2, 4],
      ["id-4", 4.5, 4],
      ["id-5", 7, 4],
    ]);
    expect(problems({ [south]: grid })).toEqual([]);
    const tight = repeatOpening(window1, { count: 2, every: 1 }, { count: 1, every: 0 }, counter());
    expect(problems({ [south]: tight })).toContain("overlap");
  });

  it("reads a pending reshape over the committed shell", () => {
    const pending = shaped({ [south]: [window1] }).feature;
    const read = readOpenings(pendingShell(shellOf(house), pending));
    expect(read.ok && read.openings.get(south)?.map((o) => o.objectid)).toEqual(["w1"]);
    const none = shaped({}, shellOf(house, pending)).feature;
    const after = readOpenings(pendingShell(shellOf(house, pending), none));
    expect(after.ok && after.openings.size).toBe(0);
  });
});

/** A flat-roofed block 6 m high from x0 to x1 east of X, 8 m deep, as the building tool makes it. */
function block(objectid: string, x0: number, x1: number): NewFeature {
  const corners: Vec2[] = [
    [x0, 0],
    [x1, 0],
    [x1, 8],
    [x0, 8],
  ];
  const footprint = toFootprint(corners.map(([x, y]): Vec2 => [X + x, Y + y]));
  if (!footprint.ok) throw new Error("footprint");
  const roof = { type: "flat" } as const;
  const built = buildBuilding({
    objectid,
    footprint: footprint.footprint,
    baseHeight: Z,
    eavesHeight: 6,
    lod: 2,
    roof,
  });
  if (!built.ok) throw new Error("building");
  return built.feature;
}

/** The wall of a tree facing south, along y = Y. */
const southOf = (tree: NewFeature) =>
  tree.children.find(
    ({ feature }) =>
      feature.className === "con:WallSurface" &&
      polygonsOf(feature, "2").every((p) => p.exterior.every((q) => q[1] === Y)),
  )?.feature.objectid ?? "";

/** What the reshaping tools read of a feature, with the openings its LoD 3 tree gives it. */
function partOf(lod2: NewFeature, lod3?: NewFeature): PartShape {
  const surfaces = lod2.children.map(
    ({ feature }): ExistingSurface => ({
      objectid: feature.objectid,
      className: feature.className,
      rings: polygonsOf(feature, "2").map((p) => p.exterior),
      ...(lod3 === undefined ? {} : { lod3: true as const }),
    }),
  );
  const standing = lod3 === undefined ? undefined : standingOpenings(shellOf(lod2, lod3));
  if (standing?.ok === false) throw new Error(JSON.stringify(standing.problems));
  const read = readPart(surfaces, {}, standing?.openings);
  if (!read.ok) throw new Error(JSON.stringify(read.problems));
  return read.part;
}

/** A tree's openings by wall, read back as the opening tool reads them, to the micrometre. */
function openingsIn(tree: NewFeature) {
  const read = readOpenings(shellOf(tree, tree));
  if (!read.ok) throw new Error(JSON.stringify(read.problems));
  const um = (v: number) => Math.round(v * 1e6) / 1e6;
  return Object.fromEntries(
    [...read.openings].map(([wall, list]) => [
      wall,
      list.map((o) => ({
        ...o,
        offset: um(o.offset),
        sill: um(o.sill),
        width: um(o.width),
        height: um(o.height),
      })),
    ]),
  );
}

const codes = (made: { ok: boolean; problems?: readonly { code: string }[] }) =>
  made.ok ? [] : (made.problems ?? []).map((p) => p.code);

describe("carrying openings through a rebuild (ADR-0024)", () => {
  const door8: Opening = { ...door, offset: 8 };
  const opened = shaped({ [south]: [window1, door8] }).feature;
  const part = partOf(house, opened);
  const gable = { type: "gable", ridgeHeight: 9 } as const;

  it("reads the openings a pending reshape gives, or none it decides about", () => {
    expect(openingsOfTree(opened)?.map((o) => [o.objectid, o.kind, o.wall])).toEqual([
      ["w1", "window", south],
      ["d1", "door", south],
    ]);
    expect(openingsOfTree(house)).toBeUndefined();
  });

  it("keeps each opening, its objectid and its place under a new roof, LoD 3 as sound as LoD 2", () => {
    const made = correctRoof({ ...HOUSE, part, eavesHeight: 6, roof: gable, newId: counter() });
    if (!made.ok) throw new Error(JSON.stringify(made.problems));
    expect(made.feature.geometries.map((g) => g.property)).toEqual([
      "core:lod2Solid",
      "core:lod3Solid",
    ]);
    expect(openingsIn(made.feature)).toEqual({ [south]: [window1, door8] });
    expect(soundness(polygonsOf(made.feature, "3"))).toEqual(sound);
  });

  it("refuses a roof an opening no longer fits under", () => {
    const low = correctRoof({
      ...HOUSE,
      part,
      eavesHeight: 2,
      roof: { type: "flat" },
      newId: counter(),
    });
    expect(codes(low)).toContain("outside");
  });

  it("refuses to rebuild a feature whose openings were not read", () => {
    const { openings: _, ...unread } = part;
    const made = correctRoof({
      ...HOUSE,
      part: unread,
      eavesHeight: 6,
      roof: gable,
      newId: counter(),
    });
    expect(codes(made)).toEqual(["lod3"]);
  });

  it("ends the LoD 3 shell of a feature left without openings", () => {
    const none = { ...part, openings: [] };
    const made = correctRoof({
      ...HOUSE,
      part: none,
      eavesHeight: 6,
      roof: gable,
      newId: counter(),
    });
    if (!made.ok) throw new Error(JSON.stringify(made.problems));
    expect(made.feature.emptied).toEqual(["core:lod3Solid"]);
    expect(polygonsOf(made.feature, "3")).toEqual([]);
  });

  const splitInput = (cutAt: number, continuing: "left" | "right"): PartSplit => ({
    ...HOUSE,
    part,
    cut: [
      [X + cutAt, Y - 1],
      [X + cutAt, Y + 9],
    ],
    continuing,
    roofs: {
      left: { eavesHeight: 6, roof: { type: "flat" } },
      right: { eavesHeight: 6, roof: { type: "flat" } },
    },
    newObjectid: "piece",
    newId: counter(),
  });
  const split = (cutAt: number, continuing: "left" | "right") =>
    splitPart(splitInput(cutAt, continuing));

  it("gives each piece of a split the openings in its walls: new ones on the piece cut off", () => {
    const made = split(6, "left");
    if (!made.ok) throw new Error(JSON.stringify(made.problems));
    expect(openingsIn(made.continuing)).toEqual({ [south]: [window1] });
    const cutOff = openingsIn(made.created);
    const [wall, list] = Object.entries(cutOff)[0] ?? [];
    expect(wall).toBe(southOf(made.created));
    expect(list).toEqual([{ ...door8, objectid: expect.not.stringMatching(/^d1$/), offset: 2 }]);
    expect(soundness(polygonsOf(made.continuing, "3"))).toEqual(sound);
    expect(soundness(polygonsOf(made.created, "3"))).toEqual(sound);
  });

  it("measures an opening again from the left end of the continuing piece's wall", () => {
    const made = split(6, "right");
    if (!made.ok) throw new Error(JSON.stringify(made.problems));
    expect(openingsIn(made.continuing)).toEqual({ [south]: [{ ...door8, offset: 2 }] });
    expect(
      Object.values(openingsIn(made.created))
        .flat()
        .map((o) => o.offset),
    ).toEqual([2]);
  });

  it("ends the LoD 3 shell of a piece whose openings all went with the other", () => {
    const doorOnly = partOf(house, shaped({ [south]: [door8] }).feature);
    const made = splitPart({ ...splitInput(6, "left"), part: doorOnly });
    if (!made.ok) throw new Error(JSON.stringify(made.problems));
    expect(made.continuing.emptied).toEqual(["core:lod3Solid"]);
    const kept = made.continuing.children.find((c) => c.feature.objectid === south)?.feature;
    expect(kept?.emptied).toEqual(["core:lod3MultiSurface", "con:fillingSurface"]);
    expect(Object.keys(openingsIn(made.created))).toHaveLength(1);
  });

  it("refuses a cut through an opening", () => {
    expect(codes(split(2.5, "left"))).toEqual(["wall"]);
  });

  it("carries a merged neighbour's openings into the continuing feature, as new ones", () => {
    const annex = block("annex", 12, 20);
    const annexSouth = southOf(annex);
    const w2: Opening = { ...window1, objectid: "w2", offset: 3 };
    const annexOpened = shapeOpenings({
      objectid: "annex",
      className: "bldg:Building",
      shell: shellOf(annex),
      openings: new Map([[annexSouth, [w2]]]),
      newId: counter(),
    });
    if (!annexOpened.ok) throw new Error(JSON.stringify(annexOpened.problems));
    const made = mergeParts({
      ...HOUSE,
      part,
      merged: [partOf(annex, annexOpened.feature)],
      eavesHeight: 6,
      roof: { type: "flat" },
      newId: counter(),
    });
    if (!made.ok) throw new Error(JSON.stringify(made.problems));
    const byWall = openingsIn(made.feature);
    expect(byWall[south]).toEqual([window1, door8]);
    const brought = Object.entries(byWall).filter(([wall]) => wall !== south);
    expect(brought.map(([, list]) => list.map((o) => [o.objectid === "w2", o.offset]))).toEqual([
      [[false, 3]],
    ]);
    expect(soundness(polygonsOf(made.feature, "3"))).toEqual(sound);
  });
});
