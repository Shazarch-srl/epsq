import { describe, expect, it } from "vitest";
import { GUIDE_REACH, type GuideTerrain, guideProfile } from "./guide-profile.ts";

const guide = { through: [0, 0], along: [1, 0] } as const;

function patch(west: number, east: number, low: number, high: number): GuideTerrain {
  return {
    positions: Float64Array.of(west, -3, low, east, -3, high, east, 3, high, west, 3, low),
    indices: Uint32Array.of(0, 1, 2, 0, 2, 3),
  };
}

describe("guideProfile", () => {
  it("follows a slope to the edge of the terrain, leaving the rest on the drawing plane", () => {
    expect(guideProfile(guide, [patch(-10, 10, 6, 14)])).toEqual([
      { plane: [-GUIDE_REACH, -10] },
      { terrain: { start: { at: -10, height: 6 }, end: { at: 0, height: 10 } } },
      { terrain: { start: { at: 0, height: 10 }, end: { at: 10, height: 14 } } },
      { plane: [10, GUIDE_REACH] },
    ]);
  });

  it("leaves an uncovered gap between terrain patches", () => {
    expect(guideProfile(guide, [patch(-20, -4, 6, 10), patch(4, 20, 12, 16)])).toContainEqual({
      plane: [-4, 4],
    });
  });

  it("follows the top of overlapping terrain as the surfaces cross", () => {
    const spans = guideProfile(guide, [patch(0, 10, 18, 8), patch(0, 10, 8, 24)]);
    const crossover = 50 / 13;
    expect(spans[1]).toEqual({
      terrain: { start: { at: 0, height: 18 }, end: { at: crossover, height: 18 - crossover } },
    });
  });

  it("uses the drawing plane when the terrain is hidden", () => {
    expect(guideProfile(guide, [])).toEqual([{ plane: [-GUIDE_REACH, GUIDE_REACH] }]);
  });
});
