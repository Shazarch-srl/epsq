import type { Vec3 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { outsideDetail } from "./terrain-layers.ts";

/** Two triangles side by side, 100 m apart, in a batch at `origin`. */
const twoTriangles = (origin: Vec3) => ({
  origin,
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 100, 0, 0, 101, 0, 0, 100, 1, 0]),
  indices: new Uint32Array([0, 1, 2, 3, 4, 5]),
});

describe("outsideDetail", () => {
  it("leaves out the triangles wholly within the detail's circle", () => {
    const batch = twoTriangles([1000, 2000, 0]);
    const kept = outsideDetail(batch, { centre: [1000, 2000, 0], radius: 10 });
    expect([...kept]).toEqual([3, 4, 5]);
  });

  it("keeps a triangle with a corner outside the circle", () => {
    const batch = twoTriangles([0, 0, 0]);
    // 0.95 of the radius: the corner at 1 m is outside a circle of 1 m.
    const kept = outsideDetail(batch, { centre: [0, 0, 0], radius: 1 });
    expect([...kept]).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
