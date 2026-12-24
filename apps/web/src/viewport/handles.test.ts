import { Ray, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { heightAlong } from "./handles.ts";

const up = new Vector3(0, 0, 1);
/** A line of sight from (0, -10, 5) through `to`. */
const through = (to: Vector3) => {
  const from = new Vector3(0, -10, 5);
  return new Ray(from, to.clone().sub(from).normalize());
};

describe("heightAlong", () => {
  it("reads the height the pointer is at on the handle's vertical line", () => {
    const at = new Vector3(0, 0, 6);
    expect(heightAlong(through(new Vector3(0, 0, 8.5)), at, up)).toBeCloseTo(2.5);
    expect(heightAlong(through(new Vector3(0, 0, 4)), at, up)).toBeCloseTo(-2);
  });

  it("says nothing looking straight down, where a height has no place on screen", () => {
    const down = new Ray(new Vector3(0, 0, 50), new Vector3(0, 0, -1));
    expect(heightAlong(down, new Vector3(0, 0, 6), up)).toBeUndefined();
  });
});
