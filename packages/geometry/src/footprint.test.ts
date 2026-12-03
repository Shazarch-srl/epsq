import { describe, expect, it } from "vitest";
import { isRectangle, signedArea, snap, toFootprint, type Vec2 } from "./footprint.ts";

const X = 390000;
const Y = 5820000;
const at = (points: [number, number][]): Vec2[] => points.map(([x, y]) => [X + x, Y + y]);
const square = at([
  [0, 0],
  [10, 0],
  [10, 8],
  [0, 8],
]);

describe("toFootprint", () => {
  it("keeps a counter-clockwise ring and drops a closing point", () => {
    const result = toFootprint([...square, square[0] as Vec2]);
    expect(result).toEqual({ ok: true, footprint: { points: square, area: 80 } });
  });

  it("turns a clockwise ring counter-clockwise", () => {
    const result = toFootprint([...square].reverse());
    if (!result.ok) throw new Error("expected a footprint");
    expect(signedArea(result.footprint.points)).toBe(80);
  });

  it("refuses fewer than 3 corners", () => {
    expect(toFootprint(square.slice(0, 2))).toMatchObject({
      ok: false,
      problems: [{ code: "too-few-points" }],
    });
  });

  it("refuses corners closer than 1 cm", () => {
    const slip = at([
      [0, 0],
      [10, 0],
      [10, 0.005],
      [10, 8],
      [0, 8],
    ]);
    expect(toFootprint(slip)).toMatchObject({
      ok: false,
      problems: [{ code: "short-edge", index: 1 }],
    });
  });

  it("refuses edges that cross", () => {
    const bowtie = at([
      [0, 0],
      [10, 8],
      [10, 0],
      [0, 8],
    ]);
    expect(toFootprint(bowtie)).toMatchObject({
      ok: false,
      problems: [{ code: "self-intersection", edges: [0, 2] }, { code: "too-small" }],
    });
  });

  it("refuses an edge that touches another", () => {
    const pinched = at([
      [0, 0],
      [10, 0],
      [10, 8],
      [5, 0],
      [0, 8],
    ]);
    expect(toFootprint(pinched)).toMatchObject({
      ok: false,
      problems: [{ code: "self-intersection" }],
    });
  });

  it("refuses footprints under 1 m²", () => {
    const tiny = at([
      [0, 0],
      [0.5, 0],
      [0.5, 0.5],
      [0, 0.5],
    ]);
    expect(toFootprint(tiny)).toMatchObject({ ok: false, problems: [{ code: "too-small" }] });
  });
});

describe("isRectangle", () => {
  it("accepts a rotated rectangle and refuses other shapes", () => {
    const rotated = at([
      [0, 0],
      [8, 6],
      [5, 10],
      [-3, 4],
    ]);
    expect(isRectangle(square)).toBe(true);
    expect(isRectangle(rotated)).toBe(true);
    expect(
      isRectangle(
        at([
          [0, 0],
          [10, 0],
          [9, 8],
          [0, 8],
        ]),
      ),
    ).toBe(false);
    expect(isRectangle(square.slice(0, 3))).toBe(false);
  });
});

describe("snap", () => {
  const edges: [Vec2, Vec2][] = [[square[0] as Vec2, square[1] as Vec2]];

  it("prefers a vertex within tolerance", () => {
    expect(snap([X + 0.3, Y + 0.2], edges, 0.5)).toEqual({ kind: "vertex", point: square[0] });
  });

  it("falls back to the nearest point on an edge", () => {
    expect(snap([X + 4, Y + 0.3], edges, 0.5)).toEqual({ kind: "edge", point: [X + 4, Y] });
  });

  it("leaves a point farther than the tolerance", () => {
    expect(snap([X + 4, Y + 2], edges, 0.5)).toEqual({ kind: "none", point: [X + 4, Y + 2] });
  });
});
