import { describe, expect, it } from "vitest";
import { wallFrame } from "./openings.ts";
import { openingWalls, wallFacing, wallOutline } from "./wall-reading.ts";

/** A gable end 6 m wide facing north-east, its left end seen from outside at (0, 0), apex 8 m up. */
const along = 6 / Math.SQRT2;
const gable = {
  objectid: "W1",
  className: "con:WallSurface",
  lod2: [
    {
      exterior: [
        [0, 0, 10],
        [-along, along, 10],
        [-along, along, 15],
        [-along / 2, along / 2, 18],
        [0, 0, 15],
        [0, 0, 10],
      ] as [number, number, number][],
    },
  ],
};

describe("wall reading", () => {
  it("says which way a wall faces and its outline from its left end at the base", () => {
    const framed = wallFrame(gable);
    if (!framed.ok) throw new Error("fixture wall");
    expect(wallFacing(framed.frame.normal)).toBe("north-east");
    expect(wallOutline(framed.frame, framed.polygon)).toEqual([
      [0, 0],
      [6, 0],
      [6, 5],
      [3, 8],
      [0, 5],
    ]);
  });

  it("lists only the walls that take doors and windows", () => {
    const roof = { ...gable, objectid: "R1", className: "con:RoofSurface" };
    const twoPolygons = { ...gable, objectid: "W2", lod2: [...gable.lod2, ...gable.lod2] };
    const surfaces = [gable, roof, twoPolygons].map((s) => ({ ...s, lod3: [], fillings: [] }));
    expect(openingWalls({ solid: true, surfaces }).map((w) => w.objectid)).toEqual(["W1"]);
  });
});
