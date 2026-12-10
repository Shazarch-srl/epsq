import { describe, expect, it } from "vitest";
import type { Roof } from "./building.ts";
import type { NewFeature } from "./feature-tree.ts";
import { type Footprint, toFootprint, type Vec2 } from "./footprint.ts";
import { mergeFootprints, mergeParts } from "./merge.ts";
import { planarityDeviation } from "./planarity.ts";
import { type ExistingSurface, type PartShape, readPart } from "./roof-correction.ts";
import { analyseShell } from "./shell.ts";
import { CLOSURE_CLASS } from "./split.ts";

function footprint(points: Vec2[]): Footprint {
  const result = toFootprint(points);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.footprint;
}

const rectangle = (x0: number, y0: number, x1: number, y1: number) =>
  footprint([
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]);

/** A flat-roofed block 6 m high; the edge `closed` (0 south, 1 east, …) is a closure. */
function block(id: string, x0: number, y0: number, x1: number, y1: number, closed: number) {
  const corners: Vec2[] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  const surfaces: ExistingSurface[] = [
    {
      objectid: `${id}-ground`,
      className: "con:GroundSurface",
      rings: [[...corners].reverse().map(([x, y]) => [x, y, 0] as const)],
    },
    ...corners.map((a, i): ExistingSurface => {
      const b = corners[(i + 1) % 4] as Vec2;
      return {
        objectid: `${id}-wall-${i}`,
        className: i === closed ? CLOSURE_CLASS : "con:WallSurface",
        rings: [
          [
            [a[0], a[1], 0],
            [b[0], b[1], 0],
            [b[0], b[1], 6],
            [a[0], a[1], 6],
          ],
        ],
      };
    }),
    {
      objectid: `${id}-roof`,
      className: "con:RoofSurface",
      rings: [corners.map(([x, y]) => [x, y, 6] as const)],
    },
  ];
  const result = readPart(surfaces);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.part;
}

function counter() {
  let n = 0;
  return () => `new-${++n}`;
}

const children = (feature: NewFeature) =>
  feature.children.map((c) => [c.feature.objectid, c.feature.className] as const);

function expectClosed(feature: NewFeature) {
  const polygons = feature.geometries[0]?.geometry.polygons ?? [];
  const analysis = analyseShell(polygons);
  expect([analysis.holeEdges, analysis.nonManifoldEdges, analysis.components]).toEqual([0, 0, 1]);
  expect(analysis.flipped).toEqual([]);
  for (const p of polygons) expect(planarityDeviation(p)).toBeLessThan(1e-6);
}

describe("mergeFootprints", () => {
  it("joins two footprints sharing a whole edge", () => {
    const result = mergeFootprints([rectangle(0, 0, 10, 8), rectangle(10, 0, 20, 8)]);
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    expect(result.footprint.area).toBeCloseTo(160);
    // The corners where they met stay, so each edge lies on one of them.
    expect(result.footprint.points).toHaveLength(6);
  });

  it("joins footprints sharing part of an edge, and three in a row", () => {
    const partly = mergeFootprints([rectangle(0, 0, 10, 8), rectangle(10, 0, 20, 5)]);
    if (!partly.ok) throw new Error(JSON.stringify(partly.problems));
    expect(partly.footprint.area).toBeCloseTo(130);
    const row = mergeFootprints([
      rectangle(0, 0, 10, 8),
      rectangle(10, 0, 20, 8),
      rectangle(20, 0, 30, 8),
    ]);
    expect(row.ok && row.footprint.area).toBeCloseTo(240);
  });

  it("joins corners a few millimetres apart", () => {
    const result = mergeFootprints([rectangle(0, 0, 10, 8), rectangle(10.004, 0, 20, 8.003)]);
    expect(result.ok).toBe(true);
  });

  it("refuses footprints that do not touch, touch at a corner, or overlap", () => {
    const apart = mergeFootprints([rectangle(0, 0, 10, 8), rectangle(11, 0, 20, 8)]);
    expect(apart).toMatchObject({ ok: false, problems: [{ code: "merge" }] });
    const corner = mergeFootprints([rectangle(0, 0, 10, 8), rectangle(10, 8, 20, 16)]);
    expect(corner).toMatchObject({ ok: false, problems: [{ code: "merge" }] });
    const overlap = mergeFootprints([rectangle(0, 0, 10, 8), rectangle(5, 0, 15, 8)]);
    expect(overlap.ok).toBe(false);
    expect(mergeFootprints([rectangle(0, 0, 10, 8)]).ok).toBe(false);
  });

  it("refuses footprints that would enclose a gap", () => {
    // A U of three blocks and a lid: the lid meets both arms, around an open yard.
    const u = mergeFootprints([
      rectangle(0, 0, 30, 5),
      rectangle(0, 5, 5, 15),
      rectangle(25, 5, 30, 15),
    ]);
    if (!u.ok) throw new Error(JSON.stringify(u.problems));
    const closed = mergeFootprints([u.footprint, rectangle(0, 15, 30, 20)]);
    expect(closed).toMatchObject({ ok: false, problems: [{ code: "merge" }] });
  });
});

describe("mergeParts", () => {
  // Two parts of one building meeting along x = 10, each closed toward the other.
  const west = block("w", 0, 0, 10, 8, 1);
  const east = block("e", 10, 0, 20, 8, 3);
  const merge = (part: PartShape, merged: PartShape[], roof: Roof = { type: "flat" }) =>
    mergeParts({
      objectid: "w",
      className: "bldg:BuildingPart",
      part,
      merged,
      eavesHeight: 6,
      roof,
      newId: counter(),
    });

  it("keeps the continuing part's ground and walls; the closures between them go", () => {
    const result = merge(west, [east]);
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    const ids = children(result.feature).map(([id]) => id);
    expect(result.feature.objectid).toBe("w");
    expect(ids).toEqual(expect.arrayContaining(["w-ground", "w-wall-0", "w-wall-2", "w-wall-3"]));
    expect(ids).not.toContain("w-wall-1");
    expect(ids.some((id) => id.startsWith("e-"))).toBe(false);
    expect(children(result.feature).filter(([, c]) => c === CLOSURE_CLASS)).toEqual([]);
    expectClosed(result.feature);
  });

  it("ends the continuing part's lower LoD when it has one", () => {
    const merged = merge({ ...west, lowerLod: "1" }, [east]);
    expect(merged.ok && merged.feature.endsBelowLod).toBe("2");
    const plain = merge(west, [east]);
    expect(plain.ok && plain.feature.endsBelowLod).toBeUndefined();
  });

  it("gives the merged part's walls new objectids of their own class", () => {
    const closedEast = block("e", 10, 0, 20, 8, 3);
    const withClosure = {
      ...closedEast,
      onEdge: closedEast.onEdge.map((s, i) =>
        i === 1 && s ? { ...s, className: CLOSURE_CLASS } : s,
      ),
    };
    const result = merge(west, [withClosure]);
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    const fresh = children(result.feature).filter(([id]) => id.startsWith("new-"));
    expect(fresh.map(([, c]) => c).sort()).toEqual(
      ["con:RoofSurface", "con:WallSurface", "con:WallSurface", CLOSURE_CLASS].sort(),
    );
  });

  it("builds a roof over the whole merged footprint", () => {
    const result = merge(west, [east], { type: "gable", ridgeHeight: 10 });
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    expectClosed(result.feature);
  });

  it("says why parts cannot be merged", () => {
    const far = block("f", 30, 0, 40, 8, 3);
    expect(merge(west, [far])).toMatchObject({ ok: false, problems: [{ code: "merge" }] });
  });
});
