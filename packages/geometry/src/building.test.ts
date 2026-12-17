import { describe, expect, it } from "vitest";
import { type BuildingInput, buildBuilding, buildShell, type ShellSurface } from "./building.ts";
import { type Footprint, toFootprint, type Vec2 } from "./footprint.ts";
import { planarityDeviation } from "./planarity.ts";
import { analyseShell } from "./shell.ts";

const X = 390000;
const Y = 5820000;
const Z = 34;

function footprint(points: [number, number][]): Footprint {
  const result = toFootprint(points.map(([x, y]): Vec2 => [X + x, Y + y]));
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.footprint;
}
const rectangle = footprint([
  [0, 0],
  [12, 0],
  [12, 8],
  [0, 8],
]);
const lShape = footprint([
  [0, 0],
  [12, 0],
  [12, 5],
  [5, 5],
  [5, 10],
  [0, 10],
]);

const trapezoid = footprint([
  [0, 0],
  [12, 0],
  [11, 8],
  [1, 8],
]);
/** Open to the north: a ridge along it would cross the outline four times. */
const uShape = footprint([
  [0, 0],
  [12, 0],
  [12, 8],
  [8, 8],
  [8, 3],
  [4, 3],
  [4, 8],
  [0, 8],
]);

/** A corner on a straight wall, as snapping onto a neighbour's wall leaves. */
const collinear = footprint([
  [0, 0],
  [6, 0],
  [12, 0],
  [12, 8],
  [0, 8],
]);

const input = (roof: BuildingInput["roof"], fp = rectangle, lod: 1 | 2 = 2) => ({
  footprint: fp,
  baseHeight: Z,
  eavesHeight: 6,
  lod,
  roof,
});

function shell(roof: BuildingInput["roof"], fp = rectangle): ShellSurface[] {
  const result = buildShell(input(roof, fp));
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.surfaces;
}

const polygons = (surfaces: readonly ShellSurface[]) =>
  surfaces.map((s) => ({ exterior: s.ring, interiors: s.holes ?? [] }));
const volume = (surfaces: readonly ShellSurface[]) => analyseShell(polygons(surfaces)).volume;

/** Closed, manifold, connected and consistently oriented. */
function shellProblems(surfaces: readonly ShellSurface[]) {
  const { holeEdges, nonManifoldEdges, components, flipped } = analyseShell(polygons(surfaces));
  return { holeEdges, nonManifoldEdges, components, flipped };
}
const sound = { holeEdges: 0, nonManifoldEdges: 0, components: 1, flipped: [] };

const cases: [string, BuildingInput["roof"], Footprint, number, number][] = [
  ["flat", { type: "flat" }, rectangle, 6, 12 * 8 * 6],
  ["flat with a straight-wall corner", { type: "flat" }, collinear, 7, 12 * 8 * 6],
  ["shed with a straight-wall corner", { type: "shed", ridgeHeight: 9 }, collinear, 7, Number.NaN],
  ["flat L-shaped", { type: "flat" }, lShape, 8, 85 * 6],
  ["shed", { type: "shed", ridgeHeight: 9 }, rectangle, 6, 12 * 8 * 6 + (12 * 8 * 3) / 2],
  ["shed L-shaped", { type: "shed", ridgeHeight: 9 }, lShape, 8, Number.NaN],
  ["gable", { type: "gable", ridgeHeight: 10 }, rectangle, 7, 12 * 8 * 6 + (12 * 8 * 4) / 2],
  ["gable over a trapezoid", { type: "gable", ridgeHeight: 10 }, trapezoid, 7, Number.NaN],
  [
    "gable over a straight-wall corner",
    { type: "gable", ridgeHeight: 10 },
    collinear,
    8,
    Number.NaN,
  ],
  ["hip", { type: "hip", ridgeHeight: 10 }, rectangle, 9, 12 * 8 * 6 + (8 * 4 * (3 * 12 - 8)) / 6],
];

/** A 30 × 20 m block around a 10 × 6 m courtyard. */
const block = (() => {
  const result = toFootprint(
    [
      [X, Y],
      [X + 30, Y],
      [X + 30, Y + 20],
      [X, Y + 20],
    ],
    [
      [
        [X + 10, Y + 7],
        [X + 20, Y + 7],
        [X + 20, Y + 13],
        [X + 10, Y + 13],
      ],
    ],
  );
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.footprint;
})();

describe("buildShell", () => {
  it("builds a closed shell around a courtyard, its walls facing into it", () => {
    const surfaces = shell({ type: "flat" }, block);
    expect(surfaces.map((s) => s.kind)).toEqual(["ground", ...Array(8).fill("wall"), "roof"]);
    expect(surfaces[0]?.holes).toHaveLength(1);
    expect(surfaces.at(-1)?.holes).toHaveLength(1);
    expect(shellProblems(surfaces)).toEqual(sound);
    expect(volume(surfaces)).toBeCloseTo((30 * 20 - 10 * 6) * 6, 6);
  });

  it("gives a building with a courtyard a flat roof only", () => {
    const result = buildShell(input({ type: "shed", ridgeHeight: 9 }, block));
    expect(result.ok || result.problems.map((p) => p.code)).toEqual(["courtyard-flat"]);
  });

  it.each(cases)("builds a closed, planar, outward %s shell", (_, roof, fp, faces, expected) => {
    const surfaces = shell(roof, fp);
    expect(surfaces).toHaveLength(faces);
    expect(shellProblems(surfaces)).toEqual(sound);
    for (const { ring } of surfaces) {
      expect(planarityDeviation({ exterior: ring })).toBeLessThan(1e-6);
    }
    const v = volume(surfaces);
    expect(v).toBeGreaterThan(0);
    if (!Number.isNaN(expected)) expect(v).toBeCloseTo(expected, 6);
  });

  it("classifies the faces of a gable roof", () => {
    const kinds = shell({ type: "gable", ridgeHeight: 10 }).map((s) => s.kind);
    expect(kinds).toEqual(["ground", "wall", "wall", "wall", "wall", "roof", "roof"]);
  });

  it("runs the ridge along the long side whichever corner the footprint starts at", () => {
    const turned = footprint([
      [12, 0],
      [12, 8],
      [0, 8],
      [0, 0],
    ]);
    const ridge = shell({ type: "gable", ridgeHeight: 10 }, turned)
      .flatMap((s) => s.ring)
      .filter((p) => p[2] === Z + 10);
    expect(new Set(ridge.map((p) => p[1] - Y))).toEqual(new Set([4]));
  });

  it("turns the ridge across the long side when asked, gables on the long walls", () => {
    const surfaces = shell({ type: "gable", ridgeHeight: 10, ridgeAcross: true });
    const ridge = surfaces.flatMap((s) => s.ring).filter((p) => p[2] === Z + 10);
    expect(new Set(ridge.map((p) => p[0] - X))).toEqual(new Set([6]));
    expect(shellProblems(surfaces)).toEqual(sound);
    expect(volume(surfaces)).toBeCloseTo(12 * 8 * 6 + (12 * 8 * 4) / 2, 6);
  });

  it("makes a pyramid of a hip roof over a square", () => {
    const square = footprint([
      [0, 0],
      [8, 0],
      [8, 8],
      [0, 8],
    ]);
    const surfaces = shell({ type: "hip", ridgeHeight: 10 }, square);
    expect(surfaces.filter((s) => s.kind === "roof").map((s) => s.ring.length)).toEqual([
      3, 3, 3, 3,
    ]);
    expect(shellProblems(surfaces)).toEqual(sound);
    expect(volume(surfaces)).toBeCloseTo(8 * 8 * 6 + (8 * 8 * 4) / 3, 6);
  });

  it("puts the low eaves of a shed roof on the longest wall", () => {
    const roof = shell({ type: "shed", ridgeHeight: 9 }).find((s) => s.kind === "roof");
    const low = roof?.ring.filter((p) => p[2] === Z + 6).map((p) => p[1] - Y);
    expect(low).toEqual([0, 0]);
  });

  it("turns a shed roof across the longest wall while keeping a valid shell", () => {
    const surfaces = shell({ type: "shed", ridgeHeight: 9, ridgeAcross: true });
    const roof = surfaces.find((surface) => surface.kind === "roof");
    const low = roof?.ring.filter((point) => Math.abs(point[2] - (Z + 6)) < 1e-6);
    expect(low?.map((point) => point[0] - X)).toEqual([12, 12]);
    expect(shellProblems(surfaces)).toEqual(sound);
    expect(volume(surfaces)).toBeCloseTo(12 * 8 * 6 + (12 * 8 * 3) / 2, 6);
  });

  /** A concave outline whose longest wall has corners on both sides of it. */
  const step = footprint([
    [0, 0],
    [3, 0],
    [3, 20],
    [6, 20],
    [6, 24],
    [1, 24],
    [0, 12],
  ]);
  const positions = [
    ["away from the longest wall", {}],
    ["along the longest wall", { ridgeAcross: true }],
    ["towards the longest wall", { slopeReversed: true }],
    ["along the longest wall the other way", { ridgeAcross: true, slopeReversed: true }],
  ] as const;

  it("faces a shed roof four ways, the low side on each wall of a rectangle", () => {
    const lowSide = positions.map(([, turn]) => {
      const roof = shell({ type: "shed", ridgeHeight: 9, ...turn }).find((s) => s.kind === "roof");
      const low = roof?.ring.filter((p) => Math.abs(p[2] - (Z + 6)) < 1e-6) ?? [];
      return low.map((p) => [p[0] - X, p[1] - Y]);
    });
    expect(lowSide).toEqual([
      [
        [0, 0],
        [12, 0],
      ],
      [
        [12, 0],
        [12, 8],
      ],
      [
        [12, 8],
        [0, 8],
      ],
      [
        [0, 0],
        [0, 8],
      ],
    ]);
  });

  describe.each([
    ["rectangle", rectangle],
    ["L-shape", lShape],
    ["U-shape", uShape],
    ["trapezoid", trapezoid],
    ["straight-wall corner", collinear],
    ["concave step", step],
  ])("a shed roof over a %s", (_, fp) => {
    it.each(positions)("rises from the eaves to the ridge, %s", (_, turn) => {
      const surfaces = shell({ type: "shed", ridgeHeight: 9, ...turn }, fp);
      const heights = surfaces.flatMap((s) => s.ring).map((p) => p[2] - Z);
      expect(Math.min(...heights.filter((h) => h > 0))).toBeCloseTo(6, 9);
      expect(Math.max(...heights)).toBeCloseTo(9, 9);
      expect(shellProblems(surfaces)).toEqual(sound);
      for (const { ring } of surfaces) {
        expect(planarityDeviation({ exterior: ring })).toBeLessThan(1e-6);
      }
    });
  });

  it.each([
    ["height", { ...input({ type: "flat" }), eavesHeight: 0 }],
    ["ridge-below-eaves", input({ type: "gable", ridgeHeight: 5 })],
    ["needs-rectangle", input({ type: "hip", ridgeHeight: 10 }, lShape)],
    ["ridge-crossing", input({ type: "gable", ridgeHeight: 10 }, uShape)],
    ["lod1-flat", input({ type: "gable", ridgeHeight: 10 }, rectangle, 1)],
  ])("refuses inputs with problem %s", (code, bad) => {
    expect(buildShell(bad)).toMatchObject({ ok: false, problems: [{ code }] });
  });
});

describe("buildBuilding", () => {
  it("makes an LoD2 Building whose solid reuses its boundary surfaces' polygons", () => {
    const result = buildBuilding({ objectid: "b1", ...input({ type: "gable", ridgeHeight: 10 }) });
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    const { feature } = result;
    expect(feature.className).toBe("bldg:Building");
    expect(feature.geometries.map((g) => [g.property, g.lod, g.geometry.type])).toEqual([
      ["core:lod2Solid", "2", "Solid"],
    ]);
    expect(
      feature.children.map((c) => [c.property, c.feature.objectid, c.feature.className]),
    ).toEqual([
      ["core:boundary", "b1-ground-1", "con:GroundSurface"],
      ["core:boundary", "b1-wall-1", "con:WallSurface"],
      ["core:boundary", "b1-wall-2", "con:WallSurface"],
      ["core:boundary", "b1-wall-3", "con:WallSurface"],
      ["core:boundary", "b1-wall-4", "con:WallSurface"],
      ["core:boundary", "b1-roof-1", "con:RoofSurface"],
      ["core:boundary", "b1-roof-2", "con:RoofSurface"],
    ]);
    const surfacePolygons = feature.children.flatMap((c) =>
      c.feature.geometries.flatMap((g) => g.geometry.polygons),
    );
    expect(feature.geometries[0]?.geometry.polygons).toEqual(surfacePolygons);
    for (const p of surfacePolygons) expect(p.exterior.at(-1)).toEqual(p.exterior[0]);
  });

  it("makes an LoD1 Building as a solid only", () => {
    const result = buildBuilding({ objectid: "b1", ...input({ type: "flat" }, rectangle, 1) });
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    expect(result.feature.children).toEqual([]);
    expect(result.feature.geometries.map((g) => [g.property, g.geometry.polygons.length])).toEqual([
      ["core:lod1Solid", 6],
    ]);
  });
});
