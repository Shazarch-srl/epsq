import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createLocalFrame } from "./local-frame.ts";

describe("createLocalFrame", () => {
  it("has no origin until one is established", () => {
    const frame = createLocalFrame();
    expect(frame.origin).toBeUndefined();
    expect(frame.earth(new THREE.Vector3(1, 2, 3))).toBeUndefined();
  });

  it("places Earth-centred points relative to the origin and back", () => {
    const frame = createLocalFrame();
    frame.establish([3_800_000, 900_000, 5_000_000]);
    const local = frame.local([3_800_010, 900_020, 5_000_030]);
    expect(local.toArray()).toEqual([10, 20, 30]);
    expect(frame.earth(local)).toEqual([3_800_010, 900_020, 5_000_030]);
  });

  it("points up away from the Earth's centre, east and north across it", () => {
    const frame = createLocalFrame();
    frame.establish([6_378_000, 0, 0]);
    expect(frame.up.toArray()).toEqual([1, 0, 0]);
    expect(frame.east.toArray()).toEqual([0, 1, 0]);
    expect(frame.north.toArray()).toEqual([0, 0, 1]);
  });

  it("finds a plan point again at a given level", () => {
    const frame = createLocalFrame();
    frame.establish([6_378_000, 0, 0]);
    const level = new THREE.Vector3(12, 4, -3);
    const at = frame.toLocal([7, 9], level);
    expect(frame.plan(at)).toEqual([7, 9]);
    expect(at.dot(frame.up)).toBe(level.dot(frame.up));
  });
});
