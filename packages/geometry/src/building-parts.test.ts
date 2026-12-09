import { describe, expect, it } from "vitest";
import { CLASS_OF, INTERIOR_WALL_CLASS } from "./building.ts";
import { snapBuildingPartCorner } from "./building-part-sides.ts";
import {
  assembleBuilding,
  buildBuildingPart,
  extendBuilding,
  partProblem,
} from "./building-parts.ts";
import type { NewFeature } from "./feature-tree.ts";
import { toFootprint } from "./footprint.ts";
import { BUILDING_PARTS } from "./part-relation.ts";
import { correctRoof, readPart } from "./roof-correction.ts";
import { analyseShell } from "./shell.ts";
import { CLOSURE_CLASS } from "./split.ts";

function block(
  objectid: string,
  x: number,
  y: number,
  width: number,
  depth: number,
  height: number,
  baseHeight = 0,
) {
  const shape = toFootprint([
    [x, y],
    [x + width, y],
    [x + width, y + depth],
    [x, y + depth],
  ]);
  if (!shape.ok) throw new Error("Bad test footprint");
  const part = buildBuildingPart({
    objectid,
    footprint: shape.footprint,
    baseHeight,
    eavesHeight: height,
    roof: { type: "flat" },
  });
  if (!part.ok) throw new Error("Bad test part");
  return part.feature;
}

const closures = (part: NewFeature) =>
  part.children.flatMap(({ feature }) =>
    feature.className === CLOSURE_CLASS
      ? feature.geometries.flatMap((g) => g.geometry.polygons)
      : [],
  );

describe("building parts", () => {
  const west = block("west", 0, 0, 10, 10, 10);
  // West as Berlin's data models bridges: every boundary surface a wall.
  const walls = {
    ...west,
    children: west.children.map((c) => ({
      ...c,
      feature: { ...c.feature, className: CLASS_OF.wall },
    })),
  };

  it("uses the chosen virtual boundary on both sides of a coincident wall", () => {
    const east = block("east", 10, 0, 10, 10, 10);
    const result = assembleBuilding("building", [], [west, east], true);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.feature.geometries).toEqual([]);
    const [a, b] = result.feature.children.map(({ feature }) => closures(feature));
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(new Set(a?.[0]?.exterior.map((p) => p.join(",")))).toEqual(
      new Set(b?.[0]?.exterior.map((p) => p.join(","))),
    );
    expect(
      result.feature.children.map(
        ({ feature }) =>
          feature.children.filter((c) => c.feature.className === CLASS_OF.wall).length,
      ),
    ).toEqual([3, 3]);
  });

  it("classifies only the shared area when the parts differ in width, ground level and height", () => {
    const east = block("east", 10, 2, 5, 6, 4, 1);
    const result = assembleBuilding("building", [], [west, east], true);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [tall, low] = result.feature.children.map(({ feature }) => feature);
    if (tall === undefined || low === undefined) throw new Error("Missing test part");
    const shared = closures(tall);
    expect(shared).toHaveLength(1);
    expect(new Set(shared[0]?.exterior.map((p) => p.join(",")))).toEqual(
      new Set(["10,2,1", "10,8,1", "10,2,5", "10,8,5"]),
    );
    expect(closures(low)).toHaveLength(1);
    const read = readPart(
      tall.children.map(({ feature }) => ({
        objectid: feature.objectid,
        className: feature.className,
        rings: feature.geometries.flatMap((g) => g.geometry.polygons.map((p) => p.exterior)),
      })),
    );
    if (!read.ok) throw new Error("Cannot read the tall part");
    expect(
      correctRoof({
        objectid: tall.objectid,
        className: tall.className,
        part: read.part,
        roof: { type: "flat" },
        eavesHeight: 8,
        newId: () => "unused",
      }),
    ).toMatchObject({ ok: false, problems: [{ code: "shared-boundary" }] });
    expect(tall.children.find((c) => c.feature.objectid === "west-wall-2")?.feature.className).toBe(
      CLASS_OF.wall,
    );
    for (const [part, volume] of [
      [tall, 1000],
      [low, 120],
    ] as const) {
      const shell = analyseShell(part.geometries.flatMap((g) => g.geometry.polygons));
      expect(shell).toMatchObject({
        holeEdges: 0,
        nonManifoldEdges: 0,
        components: 1,
        flipped: [],
      });
      expect(shell.volume).toBeCloseTo(volume);
    }
  });

  it("leaves adjacency unclassified as virtual without the author's choice", () => {
    const east = block("east", 10, 1, 5, 5, 4);
    const result = assembleBuilding("building", [], [west, east], false);
    expect(result.ok && result.feature.children.map(({ feature }) => feature)).toEqual([
      west,
      east,
    ]);
  });

  it("rejects overlaps, gaps, corner-only and edge-only contact", () => {
    const test = (part: NewFeature) => assembleBuilding("building", [], [west, part], true);
    expect(test(block("overlap", 9.9, 0, 5, 5, 5))).toMatchObject({
      ok: false,
      problem: expect.stringContaining("overlap"),
    });
    expect(test(block("gap", 10.02, 0, 5, 5, 5)).ok).toBe(false);
    expect(test(block("corner", 10, 10, 5, 5, 5)).ok).toBe(false);
    expect(test(block("edge", 10, 0, 5, 5, 5, 10)).ok).toBe(false);
  });

  it("adds a part to a single-shell building without renaming its surviving surfaces", () => {
    const east = block("east", 10, 2, 5, 6, 4);
    const result = extendBuilding(
      {
        objectid: "existing",
        relation: BUILDING_PARTS,
        version: 1,
        members: [{ feature: west }],
        main: true,
      },
      [east],
      true,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.feature.objectid).toBe("existing");
    expect(result.feature.children.map((c) => c.feature.objectid)).toEqual(["east-main", "east"]);
    expect(
      result.feature.children[0]?.feature.children.some(
        (c) => c.feature.objectid === "west-wall-2",
      ),
    ).toBe(true);
  });

  it("extends a bridge with parts of the bridge's own kind", () => {
    const bridge = { whole: "brid:Bridge", part: "brid:BridgePart", property: "brid:bridgePart" };
    const deck = { ...west, className: bridge.part };
    const result = extendBuilding(
      {
        objectid: "bridge",
        relation: bridge,
        version: 1,
        members: [{ feature: deck }],
        main: true,
      },
      [block("ramp", 10, 2, 5, 6, 4)],
      false,
    );
    if (!result.ok) throw new Error(result.problem);
    expect(result.feature.className).toBe("brid:Bridge");
    expect(result.feature.children.map((c) => [c.property, c.feature.className])).toEqual([
      ["brid:bridgePart", "brid:BridgePart"],
      ["brid:bridgePart", "brid:BridgePart"],
    ]);
  });

  it("places a point snapped in the viewport on the existing footprint in the database CRS", () => {
    expect(snapBuildingPartCorner([10.006, 5], [west])).toEqual([10, 5]);
    expect(snapBuildingPartCorner([10.006, -0.003], [west])).toEqual([10, 0]);
    expect(snapBuildingPartCorner([10.03, 5], [west])).toEqual([10.03, 5]);
  });

  it("closes two contacts on one wall and leaves the strip between them exposed", () => {
    const lower = block("lower", 10, 0, 5, 3, 5);
    const upper = block("upper", 10, 7, 5, 3, 6);
    const result = assembleBuilding("building", [], [west, lower, upper], true);
    if (!result.ok) throw new Error(result.problem);
    const first = result.feature.children[0]?.feature;
    if (first === undefined) throw new Error("Missing first part");
    expect(closures(first)).toHaveLength(2);
    expect(analyseShell(first.geometries.flatMap((g) => g.geometry.polygons)).volume).toBeCloseTo(
      1000,
    );
  });

  it("refuses to rewrite a contact face with recorded detail", () => {
    const east = block("east", 10, 0, 10, 10, 10);
    const result = assembleBuilding(
      "building",
      [{ feature: west, protectedFaces: ["west-wall-2"] }],
      [east],
      true,
    );
    expect(result).toMatchObject({
      ok: false,
      problem: expect.stringContaining("recorded detail"),
    });
  });

  describe("at an interior wall", () => {
    const east = block("east", 10, 0, 10, 10, 10);
    const interior = {
      ...west,
      children: west.children.map((c) =>
        c.feature.objectid === "west-wall-2"
          ? { ...c, feature: { ...c.feature, className: INTERIOR_WALL_CLASS } }
          : c,
      ),
    };

    it("joins the parts, keeping the interior wall", () => {
      const result = assembleBuilding("building", [], [interior, east], false);
      if (!result.ok) throw new Error(result.problem);
      const first = result.feature.children[0]?.feature;
      const kept = first?.children.find((c) => c.feature.objectid === "west-wall-2");
      expect(kept?.feature.className).toBe(INTERIOR_WALL_CLASS);
    });

    it("refuses a virtual division, which the recorded physical one contradicts", () => {
      expect(assembleBuilding("building", [], [interior, east], true)).toMatchObject({
        ok: false,
        problem: expect.stringContaining("interior wall"),
      });
    });
  });

  it("accepts a closed part standing on one level ground polygon", () => {
    expect(partProblem(west)).toBeUndefined();
  });

  it("names the base to classify as ground when every boundary is classified as a wall", () => {
    const ground = west.children.find((c) => c.feature.className === CLASS_OF.ground);
    expect(partProblem(walls)).toEqual({
      problem:
        "Its base, a level polygon facing down at 0.00 m, is a con:WallSurface, not a con:GroundSurface.",
      remedy: { kind: "classify-base", base: ground?.feature.objectid },
    });
  });

  it("says a part's shell is open when a boundary surface is missing", () => {
    const open = {
      ...west,
      children: west.children.filter((c) => c.feature.className !== CLASS_OF.roof),
    };
    expect(partProblem(open)?.problem).toContain("do not form one closed, outward-facing shell");
  });

  it("names the part that cannot join and why", () => {
    expect(
      assembleBuilding("building", [], [walls, block("east", 10, 0, 10, 10, 10)], true),
    ).toEqual({
      ok: false,
      problem: expect.stringMatching(
        /^west: Its base, a level polygon facing down at 0.00 m, is a con:WallSurface/,
      ),
    });
  });
});
