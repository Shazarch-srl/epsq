import { describe, expect, it } from "vitest";
import type { NewFeature } from "./feature-tree.ts";
import { planarityDeviation } from "./planarity.ts";
import berlin from "./roof-correction.fixture.json" with { type: "json" };
import {
  correctRoof,
  type ExistingSurface,
  joinable,
  type PartShape,
  readPart,
  standingGround,
} from "./roof-correction.ts";
import { analyseShell } from "./shell.ts";

/** Berlin's part DEBE3DHRvSUoxIfN (tile 392_5819): a stepped roof between two neighbours. */
const surfaces = berlin as unknown as ExistingSurface[];
const PART = { objectid: "DEBE3DHRvSUoxIfN", className: "bldg:BuildingPart" };

function counter() {
  let n = 0;
  return () => `new-${++n}`;
}

function read(input: readonly ExistingSurface[]): PartShape {
  const result = readPart(input);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.part;
}

function corrected(part: PartShape, eavesHeight = 20, ridgeHeight = 29) {
  const roof = { type: "gable", ridgeHeight } as const;
  const result = correctRoof({ ...PART, part, eavesHeight, roof, newId: counter() });
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.feature;
}

const children = (feature: NewFeature) =>
  feature.children.map((c) => [c.feature.objectid, c.feature.className] as const);

describe("readPart", () => {
  it("finds the surface standing on each footprint edge", () => {
    const part = read(surfaces);
    expect(part.footprint.points).toHaveLength(15);
    expect(part.onEdge.every((s) => s !== undefined)).toBe(true);
    const classes = part.onEdge.map((s) => s?.className);
    expect(classes.filter((c) => c === "con:WallSurface")).toHaveLength(9);
    expect(classes.filter((c) => c === "core:ClosureSurface")).toHaveLength(6);
    expect(new Set(part.onEdge).size).toBe(15);
    expect(part.baseHeight).toBeCloseTo(35.306, 3);
    expect(part.eavesHeight).toBeCloseTo(55.632 - 35.306, 1);
    expect(part.ridgeHeight).toBeCloseTo(64.53 - 35.306, 1);
  });

  it("joins corners closer than 1 cm only when asked, keeping what stands on each edge", () => {
    // A corner 4 mm after the ground's third, as data often has.
    const close = surfaces.map((s) => {
      if (s.className !== "con:GroundSurface") return s;
      const [ring = []] = s.rings;
      const third = ring[2] ?? [0, 0, 0];
      const near = [third[0] + 0.004, third[1], third[2]] as const;
      return { ...s, rings: [[...ring.slice(0, 3), near, ...ring.slice(3)]] };
    });
    const refused = readPart(close);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(joinable(refused.problems)).toBe(true);
    const joined = readPart(close, { joinCloseCorners: true });
    if (!joined.ok) throw new Error(JSON.stringify(joined.problems));
    expect(joined.part.joined).toBe(1);
    expect(joined.part.onEdge).toEqual(read(surfaces).onEdge);
    expect(read(surfaces).joined).toBe(0);
  });

  it("needs one ground surface of one polygon", () => {
    const without = surfaces.filter((s) => s.className !== "con:GroundSurface");
    expect(readPart(without)).toMatchObject({ ok: false, problems: [{ code: "ground" }] });
  });
});

describe("standingGround", () => {
  it("stands on the single ground polygon", () => {
    expect(standingGround(["only"])).toEqual({ ok: true, ground: "only" });
  });

  it("says there is no ground surface when none is classified as one", () => {
    expect(standingGround([])).toMatchObject({
      ok: false,
      problem: {
        code: "ground",
        message: expect.stringContaining("classified as a ground surface"),
      },
    });
  });

  it("says how many polygons the ground has when it has more than one", () => {
    expect(standingGround(["a", "b"])).toMatchObject({
      ok: false,
      problem: { message: expect.stringContaining("has 2 polygons") },
    });
  });
});

describe("correctRoof", () => {
  const part = read(surfaces);
  const feature = corrected(part);
  const kept = new Set([part.ground, ...part.onEdge].map((s) => s?.objectid));

  it("keeps the part, its ground and what stands on the footprint, with their classes", () => {
    expect(feature.objectid).toBe(PART.objectid);
    expect(feature.className).toBe(PART.className);
    const old = new Map(surfaces.map((s) => [s.objectid, s.className]));
    for (const [objectid, className] of children(feature).filter(([id]) => kept.has(id))) {
      expect(className).toBe(old.get(objectid));
    }
    expect(children(feature).filter(([id]) => kept.has(id))).toHaveLength(16);
  });

  it("makes a new roof and leaves out the old one and the walls on it", () => {
    const fresh = children(feature).filter(([id]) => !kept.has(id));
    expect(fresh.map(([, className]) => className)).toEqual(["con:RoofSurface", "con:RoofSurface"]);
    const left = surfaces.filter((s) => !children(feature).some(([id]) => id === s.objectid));
    expect(left.map((s) => s.className).sort()).toEqual([
      "con:RoofSurface",
      "con:RoofSurface",
      "con:RoofSurface",
      "con:WallSurface",
      "con:WallSurface",
      "con:WallSurface",
    ]);
  });

  it("builds a closed, planar solid from the surfaces' polygons, all with new ids", () => {
    const solid = feature.geometries[0]?.geometry;
    expect(solid?.type).toBe("Solid");
    const polygons = solid?.polygons ?? [];
    const analysis = analyseShell(polygons);
    expect([analysis.holeEdges, analysis.nonManifoldEdges, analysis.components]).toEqual([0, 0, 1]);
    expect(analysis.flipped).toEqual([]);
    for (const p of polygons) expect(planarityDeviation(p)).toBeLessThan(1e-6);
    const surfacePolygons = feature.children.flatMap((c) =>
      c.feature.geometries.flatMap((g) => g.geometry.polygons),
    );
    expect(polygons).toEqual(surfacePolygons);
    const ids = [
      solid?.objectid,
      ...polygons.map((p) => p.objectid),
      ...feature.children.map((c) => c.feature.geometries[0]?.geometry.objectid),
    ];
    expect(ids.every((id) => id?.startsWith("new-"))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("turns the ridge across the part and keeps the same surfaces", () => {
    const result = correctRoof({
      ...PART,
      part,
      eavesHeight: 20,
      roof: { type: "gable", ridgeHeight: 29, ridgeAcross: true },
      newId: counter(),
    });
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    const polygons = result.feature.geometries[0]?.geometry.polygons ?? [];
    const analysis = analyseShell(polygons);
    expect([analysis.holeEdges, analysis.nonManifoldEdges, analysis.components]).toEqual([0, 0, 1]);
    expect(children(result.feature).filter(([id]) => kept.has(id))).toHaveLength(16);
    // The ridge runs another way: its two ends are not where the lengthwise ridge's are.
    const ridgeEnds = (f: NewFeature) =>
      (f.geometries[0]?.geometry.polygons ?? [])
        .flatMap((p) => p.exterior)
        .filter((p) => p[2] === part.baseHeight + 29)
        .map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`)
        .sort();
    expect(new Set(ridgeEnds(result.feature))).not.toEqual(new Set(ridgeEnds(feature)));
  });

  it("keeps one objectid for a wall standing on two edges, one polygon each", () => {
    const at = (x: number, y: number, z: number) => [390000 + x, 5820000 + y, z] as const;
    const wall = (id: string, ...corners: [number, number][]): ExistingSurface => ({
      objectid: id,
      className: "con:WallSurface",
      rings: [
        [
          ...corners.map(([x, y]) => at(x, y, 0)),
          ...corners.reverse().map(([x, y]) => at(x, y, 6)),
        ],
      ],
    });
    const straight: ExistingSurface[] = [
      {
        objectid: "g",
        className: "con:GroundSurface",
        rings: [[at(0, 0, 0), at(0, 8, 0), at(12, 8, 0), at(12, 0, 0), at(6, 0, 0), at(0, 0, 0)]],
      },
      wall("south", [0, 0], [6, 0], [12, 0]),
      wall("east", [12, 0], [12, 8]),
      wall("north", [12, 8], [0, 8]),
    ];
    const reshaped = corrected(read(straight), 6, 10);
    const polygonsOf = (id: string) =>
      reshaped.children.find((c) => c.feature.objectid === id)?.feature.geometries[0]?.geometry
        .polygons.length;
    expect(polygonsOf("south")).toBe(2);
    expect(polygonsOf("east")).toBe(1);
    // The west edge had no wall: it gets a new one.
    expect(children(reshaped).filter(([, c]) => c === "con:WallSurface")).toHaveLength(4);
  });

  it("says why a roof cannot be built", () => {
    const result = correctRoof({
      ...PART,
      part,
      eavesHeight: 20,
      roof: { type: "gable", ridgeHeight: 10 },
      newId: counter(),
    });
    expect(result).toMatchObject({ ok: false, problems: [{ code: "ridge-below-eaves" }] });
  });
});
