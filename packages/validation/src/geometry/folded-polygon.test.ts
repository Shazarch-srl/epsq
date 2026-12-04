import type { Vec3 } from "@gromatica/geometry";
import { describe, expect, it } from "vitest";
import { foldedPolygon } from "./folded-polygon.ts";

const check = (exterior: Vec3[], toleranceDegrees = foldedPolygon.defaults.toleranceDegrees) =>
  foldedPolygon.check(
    { objectid: "B1", polygons: [{ id: "roof-1", exterior }] },
    { toleranceDegrees },
  );

/** A 10 m × 2 cm strip with one corner raised 9 mm: within 1 cm of a plane, yet bent. */
const strip: Vec3[] = [
  [0, 0, 0],
  [10, 0, 0],
  [10, 0.02, 0.009],
  [0, 0.02, 0],
  [0, 0, 0],
];

describe("geometry.folded-polygon", () => {
  it("accepts a flat polygon", () => {
    const flat: Vec3[] = [
      [0, 0, 5],
      [8, 0, 5],
      [8, 6, 5],
      [0, 6, 5],
      [0, 0, 5],
    ];
    expect(check(flat, 1)).toEqual([]);
  });

  it("reports a fold beyond the tolerance (204)", () => {
    expect(check(strip)).toEqual([]);
    const [finding] = check(strip, 5);
    expect(finding).toMatchObject({
      ruleId: "geometry.folded-polygon",
      details: { val3dityCode: 204, polygonId: "roof-1", toleranceDegrees: 5 },
    });
    expect(finding?.message).toContain("Split it into flat parts");
  });
});
