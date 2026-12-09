import { describe, expect, it } from "vitest";
import { noWallForOpenings } from "./opening-refusal.ts";
import type { Polygon } from "./planarity.ts";

const square: Polygon = {
  exterior: [
    [0, 0, 0],
    [1, 0, 0],
    [1, 0, 1],
    [0, 0, 1],
    [0, 0, 0],
  ],
};
const surface = (lod2: Polygon[], lod3: Polygon[]) => ({
  objectid: "w",
  className: "con:WallSurface",
  lod2,
  lod3,
  fillings: [],
});

describe("noWallForOpenings", () => {
  it("says that an LoD 3 made elsewhere is not changed yet", () => {
    const shell = { solid: false, surfaces: [surface([], [square, square])] };
    expect(noWallForOpenings([shell])).toMatch(/LoD 3 made elsewhere/);
  });

  it("says which walls take openings when the walls are in LoD 2", () => {
    const shell = { solid: true, surfaces: [surface([square, square], [])] };
    expect(noWallForOpenings([shell])).toMatch(/made of one vertical polygon/);
  });
});
