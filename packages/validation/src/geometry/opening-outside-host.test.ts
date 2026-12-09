import type { Polygon, Vec3 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { openingOutsideHost } from "./opening-outside-host.ts";

/** A wall facing south, 12 m long and 6 m high, with a window hole and a door notch. */
const at = (x: number, z: number): Vec3 => [390000 + x, 5820000, 34 + z];
const wall = {
  exterior: [
    at(0, 0),
    at(5, 0),
    at(5, 2),
    at(6, 2),
    at(6, 0),
    at(12, 0),
    at(12, 6),
    at(0, 6),
    at(0, 0),
  ],
  interiors: [[at(2, 1), at(2, 2.5), at(3.2, 2.5), at(3.2, 1), at(2, 1)]],
};
const window1 = [at(2, 1), at(3.2, 1), at(3.2, 2.5), at(2, 2.5), at(2, 1)];
const door = [at(5, 0), at(6, 0), at(6, 2), at(5, 2), at(5, 0)];

const check = (exterior: Vec3[], hostPolygons: Polygon[] = [wall]) =>
  openingOutsideHost.check(
    { objectid: "w1", polygons: [{ exterior }], host: "wall", hostPolygons },
    openingOutsideHost.defaults,
  );

describe("openingOutsideHost", () => {
  it("accepts a window sealing its hole and a door sealing its notch", () => {
    expect(check(window1)).toEqual([]);
    expect(check(door)).toEqual([]);
  });

  it("finds an opening moved off its hole, or out of the wall's plane", () => {
    const moved = window1.map(([x, y, z]): Vec3 => [x + 0.5, y, z]);
    expect(check(moved).map((f) => f.ruleId)).toEqual(["geometry.opening-outside-host"]);
    const out = window1.map(([x, y, z]): Vec3 => [x, y + 0.05, z]);
    expect(check(out)).toHaveLength(1);
  });

  it("accepts an opening sealing a gap left by the pieces its host is made of", () => {
    // The wall in four polygons around the window, as LoD 3 models from BIM often are.
    const piece = (corners: Vec3[]): Polygon => ({ exterior: [...corners, corners[0] as Vec3] });
    const pieces = [
      piece([at(0, 0), at(12, 0), at(12, 1), at(0, 1)]),
      piece([at(0, 2.5), at(12, 2.5), at(12, 6), at(0, 6)]),
      piece([at(0, 1), at(2, 1), at(2, 2.5), at(0, 2.5)]),
      piece([at(3.2, 1), at(12, 1), at(12, 2.5), at(3.2, 2.5)]),
    ];
    expect(check(window1, pieces)).toEqual([]);
    const moved = window1.map(([x, y, z]): Vec3 => [x + 0.5, y, z + 0.2]);
    expect(check(moved, pieces)).toHaveLength(1);
  });

  it("finds an opening whose host has no hole for it", () => {
    const plain = {
      exterior: wall.exterior.slice(0, 1).concat([at(12, 0), at(12, 6), at(0, 6), at(0, 0)]),
    };
    expect(check(window1, [plain])).toHaveLength(1);
  });
});
