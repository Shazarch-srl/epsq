import { describe, expect, it } from "vitest";
import { crsView, crsViewPoints, fromCrsView, toCrsView } from "./crs-view.ts";
import type { Vec3 } from "./planarity.ts";

/** A transform like PostGIS's near one place: turned, slightly scaled and far from the origin. */
const transform = ([x, y, z]: Vec3): Vec3 => {
  const [e, n] = [(x - 390_000) * 0.9996, (y - 5_819_000) * 0.9996];
  return [3_782_000 - 0.8 * n + 0.6 * z, 902_000 + e, 5_038_000 + 0.6 * n + 0.8 * z];
};
const at: Vec3 = [390_120, 5_819_240, 34.5];
const view = crsView(at, crsViewPoints(at).map(transform));

describe("crsView", () => {
  it("places a point near it where the transform does", () => {
    const point: Vec3 = [390_163.25, 5_819_198.5, 47.75];
    toCrsView(view, point).forEach((c, i) => {
      expect(c).toBeCloseTo(transform(point)[i] as number, 6);
    });
  });

  it("reads a point back in the database CRS", () => {
    const point: Vec3 = [390_101.12, 5_819_260.4, 12.3];
    fromCrsView(view, toCrsView(view, point)).forEach((c, i) => {
      expect(c).toBeCloseTo(point[i] as number, 6);
    });
  });

  it("refuses to stand on fewer than its four points", () => {
    expect(() => crsView(at, [at])).toThrow("four points");
  });
});
