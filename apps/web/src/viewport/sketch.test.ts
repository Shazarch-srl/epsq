import { describe, expect, it } from "vitest";
import { crossesOutline, planArea, squareTo } from "./sketch.ts";

describe("squareTo", () => {
  it("keeps the first edge east–west or north–south", () => {
    expect(squareTo([0, 0], undefined, [10, 2])).toEqual([10, 0]);
    expect(squareTo([0, 0], undefined, [1, -7])).toEqual([0, -7]);
  });

  it("goes across the last edge at a right angle when the pointer is nearer that way", () => {
    // Last edge runs east; the pointer is up and a little ahead.
    const [x, y] = squareTo([10, 0], [0, 0], [11, 8]);
    expect(x).toBeCloseTo(10);
    expect(y).toBeCloseTo(8);
  });

  it("goes on along the last edge when the pointer is nearer that way", () => {
    // Last edge runs north-east; the pointer is further along it, slightly off.
    const [x, y] = squareTo([1, 1], [0, 0], [3, 2.8]);
    expect(x).toBeCloseTo(2.9);
    expect(y).toBeCloseTo(2.9);
  });

  it("treats a zero-length last edge like no edge", () => {
    expect(squareTo([5, 5], [5, 5], [5, 9])).toEqual([5, 9]);
  });
});

describe("planArea", () => {
  it("measures a 12 × 8 m rectangle whichever way it is drawn", () => {
    const rectangle = [
      [0, 0],
      [12, 0],
      [12, 8],
      [0, 8],
    ] as const;
    expect(planArea(rectangle)).toBe(96);
    expect(planArea([...rectangle].reverse())).toBe(96);
  });

  it("is zero for fewer than three corners or corners on a line", () => {
    expect(planArea([[0, 0]])).toBe(0);
    expect(
      planArea([
        [0, 0],
        [1, 1],
        [2, 2],
      ]),
    ).toBe(0);
  });
});

describe("crossesOutline", () => {
  const corners = [
    [0, 0],
    [10, 0],
    [10, 10],
  ] as const;

  it("flags an edge that would cut through an earlier one", () => {
    expect(crossesOutline(corners, [5, -5])).toBe(true);
  });

  it("lets an edge go on without crossing, or close on the first corner", () => {
    expect(crossesOutline(corners, [0, 10])).toBe(false);
    expect(crossesOutline(corners, [0, 0])).toBe(false);
  });

  it("has nothing to cross with fewer than three corners", () => {
    expect(crossesOutline([[0, 0]], [5, 5])).toBe(false);
    expect(crossesOutline([], [5, 5])).toBe(false);
  });
});
