import { describe, expect, it } from "vitest";
import { cross, distance, magnitude, unit } from "./vector.ts";

// Large CRS-like coordinates on purpose: precision must hold far from the origin.
const E = 292_000;
const N = 4_641_000;

describe("distance", () => {
  it("is the straight line between two points in space", () => {
    expect(distance([E, N, 20], [E + 3, N + 4, 32])).toBe(13);
  });

  it("is zero between a point and itself", () => {
    expect(distance([E, N, 20], [E, N, 20])).toBe(0);
  });
});

describe("cross", () => {
  it("follows the right hand: east across north points up", () => {
    expect(cross([1, 0, 0], [0, 1, 0])).toEqual([0, 0, 1]);
  });
});

describe("unit", () => {
  it("keeps the direction and makes the length 1", () => {
    const u = unit([3, 0, 4]);
    expect(magnitude(u)).toBeCloseTo(1, 12);
    expect(u[0] / u[2]).toBeCloseTo(3 / 4, 12);
  });
});
