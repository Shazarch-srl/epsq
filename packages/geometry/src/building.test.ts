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

const volume = (surfaces: readonly ShellSurface[]) =>
  analyseShell(surfaces.map((s) => ({ exterior: s.ring }))).volume;

/** Closed, manifold, connected and consistently oriented. */
function shellProblems(surfaces: readonly ShellSurface[]) {
  const { holeEdges, nonManifoldEdges, components, flipped } = analyseShell(
    surfaces.map((s) => ({ exterior: s.ring })),
  );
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
  ["hip", { type: "hip", ridgeHeight: 10 }, rectangle, 9, 12 * 8 * 6 + (8 * 4 * (3 * 12 - 8)) / 6],
];

describe("buildShell", () => {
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

  it.each([
    ["height", { ...input({ type: "flat" }), eavesHeight: 0 }],
    ["ridge-below-eaves", input({ type: "gable", ridgeHeight: 5 })],
    ["needs-rectangle", input({ type: "hip", ridgeHeight: 10 }, lShape)],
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
