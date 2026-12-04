import type { Vec3 } from "@gromatica/geometry";
import { describe, expect, it } from "vitest";
import { nonPlanarPolygon } from "./non-planar-polygon.ts";

const flat: Vec3[] = [
  [0, 0, 10],
  [8, 0, 10],
  [8, 6, 10],
  [0, 6, 10],
];
const warped = (dz: number): Vec3[] => [...flat.slice(0, 3), [0, 6, 10 + dz]];
const check = (exterior: Vec3[], toleranceMeters = nonPlanarPolygon.defaults.toleranceMeters) =>
  nonPlanarPolygon.check(
    { objectid: "BLDG_1", polygons: [{ id: "roof-1", exterior }] },
    { toleranceMeters },
  );

describe("geometry.non-planar-polygon", () => {
  it("accepts planar polygons", () => {
    expect(check(flat)).toEqual([]);
  });

  it("reports a warped polygon with val3dity code and actionable message", () => {
    const [finding] = check(warped(0.2));
    expect(finding).toMatchObject({
      ruleId: "geometry.non-planar-polygon",
      ruleVersion: 1,
      severity: "error",
      objectid: "BLDG_1",
      details: { val3dityCode: 203, polygonId: "roof-1" },
    });
    expect(finding?.message).toContain("roof-1");
  });

  it("respects the tolerance", () => {
    // Lifting one corner of a quad by 8 cm moves vertices about 2 cm off the fitted plane.
    expect(check(warped(0.08), 0.01)).toHaveLength(1);
    expect(check(warped(0.08), 0.05)).toEqual([]);
  });

  it("ignores polygons without area", () => {
    const line: Vec3[] = [
      [0, 0, 0],
      [1, 0, 0],
      [2, 0, 0],
    ];
    expect(check(line)).toEqual([]);
  });
});
