import type { Vec3 } from "@gromatica/geometry";
import { describe, expect, it } from "vitest";
import { invalidRing } from "./invalid-ring.ts";

const check = (exterior: Vec3[], interiors: Vec3[][] = []) =>
  invalidRing
    .check(
      { objectid: "B1", polygons: [{ id: "wall-1", exterior, interiors }] },
      invalidRing.defaults,
    )
    .map((f) => [f.details.val3dityCode, f.details.ringIndex, f.message]);

/** A vertical wall at large CRS coordinates. */
const X = 390000;
const wall: Vec3[] = [
  [X, 0, 0],
  [X + 8, 0, 0],
  [X + 8, 0, 3],
  [X, 0, 3],
  [X, 0, 0],
];

describe("geometry.invalid-ring", () => {
  it("accepts a simple ring", () => {
    expect(check(wall)).toEqual([]);
  });

  it("reports a ring with fewer than 3 distinct corners (101)", () => {
    const sliver: Vec3[] = [
      [X, 0, 0],
      [X + 8, 0, 0],
      [X + 8.0005, 0, 0],
      [X, 0, 0],
    ];
    expect(check(sliver)).toMatchObject([[101, 0, expect.stringContaining("fewer than 3")]]);
  });

  it("reports corners closer than 1 mm (102)", () => {
    const doubled: Vec3[] = [...wall.slice(0, 2), [X + 8.0004, 0, 0], ...wall.slice(2)];
    expect(check(doubled)).toMatchObject([[102, 0, expect.stringContaining("corners 2 and 3")]]);
  });

  it("reports an outline that crosses itself in its own plane (104)", () => {
    const bowtie: Vec3[] = [
      [X, 0, 0],
      [X + 8, 0, 3],
      [X + 8, 0, 0],
      [X, 0, 3],
      [X, 0, 0],
    ];
    expect(check(bowtie)).toMatchObject([[104, 0, expect.stringContaining("crosses")]]);
  });

  it("checks holes too, naming them", () => {
    const hole: Vec3[] = [
      [X + 1, 0, 1],
      [X + 2, 0, 1],
      [X + 2, 0, 1],
      [X + 1, 0, 2],
      [X + 1, 0, 1],
    ];
    expect(check(wall, [hole])).toMatchObject([[102, 1, expect.stringContaining("Hole 1")]]);
  });
});
