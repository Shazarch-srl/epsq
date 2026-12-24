import { describe, expect, it } from "vitest";
import { facingOf, newellNormal, planarityDeviation, type Vec3 } from "./planarity.ts";

// Large CRS-like coordinates on purpose: precision must hold far from the origin.
const E = 292_000;
const N = 4_641_000;
const square: Vec3[] = [
  [E, N, 20],
  [E + 10, N, 20],
  [E + 10, N + 10, 20],
  [E, N + 10, 20],
];

describe("newellNormal", () => {
  it("points up for a counter-clockwise horizontal ring", () => {
    const [x, y, z] = newellNormal(square);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(0);
    expect(z).toBeGreaterThan(0);
  });

  it("ignores a repeated closing point", () => {
    expect(newellNormal([...square, square[0] as Vec3])).toEqual(newellNormal(square));
  });
});

describe("facingOf", () => {
  const level: Vec3[] = [
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
  ];

  it("faces up when counter-clockwise seen from above, and down when clockwise", () => {
    expect(facingOf(level)).toBe("up");
    expect(facingOf([...level].reverse())).toBe("down");
  });

  it("faces to the side when upright", () => {
    expect(
      facingOf([
        [0, 0, 0],
        [1, 0, 0],
        [1, 0, 1],
        [0, 0, 1],
      ]),
    ).toBe("side");
  });

  it("faces nowhere without an area", () => {
    expect(
      facingOf([
        [0, 0, 0],
        [1, 0, 0],
        [2, 0, 0],
      ]),
    ).toBeUndefined();
  });
});

describe("planarityDeviation", () => {
  it("is zero for a planar polygon", () => {
    expect(planarityDeviation({ exterior: square })).toBeCloseTo(0, 9);
  });

  it("measures a lifted vertex", () => {
    const lifted: Vec3[] = [...square.slice(0, 3), [E, N + 10, 20.08]];
    const deviation = planarityDeviation({ exterior: lifted });
    expect(deviation).toBeGreaterThan(0.01);
    expect(deviation).toBeLessThan(0.08);
  });

  it("includes holes", () => {
    const hole: Vec3[] = [
      [E + 2, N + 2, 20],
      [E + 4, N + 2, 20.5],
      [E + 4, N + 4, 20],
    ];
    expect(planarityDeviation({ exterior: square, interiors: [hole] })).toBeGreaterThan(0.3);
  });

  it("is not misled by a strip whose own normal is noise", () => {
    // Berlin's LoD 2 tile: a wall 3 mm wide and 26 m high, 2.7 m long at its top.
    const strip: Vec3[] = [
      [E, N, 0],
      [E - 2.367, N - 1.226, 0.003],
      [E - 2.367, N - 1.226, -25.742],
      [E - 2.37, N - 1.227, -25.742],
      [E - 2.37, N - 1.227, 0.054],
      [E, N, 0.054],
    ];
    expect(planarityDeviation({ exterior: strip })).toBeLessThan(0.001);
  });

  it("is undefined for a ring without area", () => {
    const collinear: Vec3[] = [
      [E, N, 0],
      [E + 1, N, 0],
      [E + 2, N, 0],
    ];
    expect(planarityDeviation({ exterior: collinear })).toBeUndefined();
  });
});
