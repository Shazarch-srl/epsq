import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { targetsPast } from "./drawing-snap.ts";
import type { PlanPoint, PlanSegment } from "./sketch.ts";

const plan = (p: Vector3): PlanPoint => [p.x, p.y];
const mine: PlanPoint[] = [
  [0, 0],
  [10, 0],
];
const corners = [new Vector3(0, 0, 0), new Vector3(10, 0, 0), new Vector3(10, 4, 0)];
const facades: PlanSegment[] = [
  [
    [0, 0],
    [10, 0],
  ],
  [
    [10, 0],
    [10, 4],
  ],
];
const targets = {
  cornersNear: () => corners,
  snapCornersNear: () => corners,
  facadesNear: () => facades,
};

describe("targetsPast", () => {
  const past = targetsPast(targets, mine, plan);

  it("leaves out the outline's own corners and edges, so a small move does not stick", () => {
    expect(past.snapCornersNear(new Vector3(), 1)).toEqual([corners[2]]);
    expect(past.facadesNear([0, 0], 1)).toEqual([facades[1]]);
  });
});
