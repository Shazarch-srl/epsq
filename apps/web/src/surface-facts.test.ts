import type { Vec3 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { surfaceFacts } from "./surface-facts.ts";

const square = (z: number): Vec3[] => [
  [0, 0, z],
  [1, 0, z],
  [1, 1, z],
  [0, 1, z],
];
const surface = (objectid: string, rings: Vec3[][]) => ({
  objectid,
  className: "con:WallSurface",
  rings,
});

describe("surfaceFacts", () => {
  it("says a level surface's facing and height", () => {
    const facts = surfaceFacts([surface("under", [square(36.45).reverse()])]);
    expect(facts.get("under")).toBe("faces down · 36.45 m");
  });

  it("gives a sloping or upright surface its range of heights", () => {
    const wall: Vec3[] = [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 3],
      [0, 0, 3],
    ];
    expect(surfaceFacts([surface("wall", [wall])]).get("wall")).toBe(
      "faces sideways · 0.00–3.00 m",
    );
  });

  it("says when its polygons face different ways", () => {
    const facts = surfaceFacts([surface("both", [square(0), square(0).reverse()])]);
    expect(facts.get("both")).toBe("faces several ways · 0.00 m");
  });

  it("says only the height of a surface without area", () => {
    const line: Vec3[] = [
      [0, 0, 2],
      [1, 0, 2],
      [2, 0, 2],
    ];
    expect(surfaceFacts([surface("flat", [line])]).get("flat")).toBe("2.00 m");
  });
});
