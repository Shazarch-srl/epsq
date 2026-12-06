import { describe, expect, it } from "vitest";
import { isRectangle, signedArea, snap, squareUp, toFootprint, type Vec2 } from "./footprint.ts";

const X = 390000;
const Y = 5820000;
const at = (points: [number, number][]): Vec2[] => points.map(([x, y]) => [X + x, Y + y]);
const square = at([
  [0, 0],
  [10, 0],
  [10, 8],
  [0, 8],
]);

describe("toFootprint with courtyards", () => {
  const outline = at([
    [0, 0],
    [30, 0],
    [30, 20],
    [0, 20],
  ]);
  const yard = (x: number, y: number, w: number, h: number) =>
    at([
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ]);

  it("keeps courtyards clockwise and leaves them out of the area", () => {
    const result = toFootprint(outline, [yard(2, 2, 5, 4), [...yard(20, 10, 4, 4)].reverse()]);
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    expect(result.footprint.area).toBeCloseTo(600 - 20 - 16, 9);
    for (const hole of result.footprint.holes ?? []) expect(signedArea(hole)).toBeLessThan(0);
    expect(result.footprint.holes).toHaveLength(2);
  });

  it("has no holes when there are no courtyards", () => {
    const result = toFootprint(outline);
    expect(result.ok && "holes" in result.footprint).toBe(false);
  });

  it.each([
    ["outside the outline", yard(40, 2, 5, 5), "inside the outline"],
    ["touching the outline", yard(0, 2, 5, 5), "inside the outline"],
    ["crossing the outline", yard(25, 2, 10, 5), "inside the outline"],
    ["too small", yard(2, 2, 0.5, 0.5), "smaller than"],
    [
      "with crossing edges",
      at([
        [2, 2],
        [6, 6],
        [6, 2],
        [2, 6],
      ]),
      "edges cross",
    ],
  ])("refuses a courtyard %s", (_, hole, message) => {
    const result = toFootprint(outline, [hole]);
    expect(result).toMatchObject({
      ok: false,
      problems: [{ code: "courtyard", courtyard: 1, message: expect.stringContaining(message) }],
    });
  });

  it("refuses courtyards that overlap or nest", () => {
    for (const second of [yard(4, 4, 5, 5), yard(3, 3, 1, 1)]) {
      const result = toFootprint(outline, [yard(2, 2, 8, 8), second]);
      expect(result).toMatchObject({
        ok: false,
        problems: [{ courtyard: 2, message: expect.stringContaining("another courtyard") }],
      });
    }
  });
});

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

describe("squareUp", () => {
  const E = 392_950;
  const N = 5_819_700;
  const at = (points: Vec2[]): Vec2[] => points.map(([x, y]) => [E + x, N + y]);

  it("turns a hand-drawn quadrilateral into a rectangle of about the same size and place", () => {
    const drawn = at([
      [0, 0],
      [12.2, 0.4],
      [11.9, 8.3],
      [-0.2, 7.8],
    ]);
    const squared = squareUp(drawn);
    expect(squared).toBeDefined();
    const points = squared as Vec2[];
    expect(isRectangle(points)).toBe(true);
    expect(Math.abs(signedArea(points) - signedArea(drawn))).toBeLessThan(1.5);
    points.forEach((p, i) => {
      const d = drawn[i] as Vec2;
      expect(Math.hypot(p[0] - d[0], p[1] - d[1])).toBeLessThan(0.6);
    });
  });

  it("keeps the direction the corners run", () => {
    const clockwise = at([
      [0, 0],
      [0.3, 8],
      [10, 8.2],
      [10, 0],
    ]);
    const points = squareUp(clockwise) as Vec2[];
    expect(Math.sign(signedArea(points))).toBe(Math.sign(signedArea(clockwise)));
  });

  it("leaves an exact rectangle as it is", () => {
    const rectangle = at([
      [0, 0],
      [10, 0],
      [10, 6],
      [0, 6],
    ]);
    const points = squareUp(rectangle) as Vec2[];
    points.forEach((p, i) => {
      const r = rectangle[i] as Vec2;
      expect(Math.hypot(p[0] - r[0], p[1] - r[1])).toBeLessThan(1e-6);
    });
  });

  it("refuses shapes that are not roughly rectangular", () => {
    expect(
      squareUp(
        at([
          [0, 0],
          [10, 0],
          [14, 6],
          [0, 6],
        ]),
      ),
    ).toBeUndefined();
    expect(
      squareUp(
        at([
          [0, 0],
          [10, 0],
          [10, 6],
          [5, 9],
          [0, 6],
        ]),
      ),
    ).toBeUndefined();
  });
});
