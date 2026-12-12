import type { Vec3 } from "@epsq/geometry";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createLocalFrame } from "./local-frame.ts";
import { createMapFeatureOverlay } from "./map-feature-overlay.ts";
import type { MapFeatures } from "./viewport.ts";

const origin: Vec3 = [6378137, 0, 0];

// At this origin, east and north are Y and Z. The camera looks straight down.
const at = (x: number, y: number): Vec3 => [origin[0], x, y];
const square = (left: number, right: number, bottom: number, top: number) => [
  at(left, bottom),
  at(right, bottom),
  at(right, top),
  at(left, top),
  at(left, bottom),
];

function view(features: MapFeatures["features"]) {
  const frame = createLocalFrame();
  frame.establish(origin);
  const camera = new THREE.OrthographicCamera(-50, 50, 50, -50, 1, 200);
  camera.up.set(0, 0, 1);
  camera.position.set(100, 0, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const canvas = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
  } as HTMLCanvasElement;
  const overlay = createMapFeatureOverlay({
    scene: new THREE.Scene(),
    frame,
    camera,
    canvas,
    invalidate: () => {},
  });
  overlay.show([{ layer: "reference", features }]);
  return (east: number, north: number) => overlay.featureAt(100 + east * 2, 100 - north * 2);
}

describe("picking vector map features", () => {
  it("finds the interior of each polygon in a feature and leaves holes empty", () => {
    const lines = [square(-40, 0, -20, 20), square(-26, -14, -7, 7), square(12, 35, -20, 20)];
    const pick = view([
      { index: 1, lines, polygonRings: [[0, 1], [2]], points: [], vertices: lines.flat() },
    ]);
    expect(pick(-34, 0)).toEqual({ layer: "reference", index: 1 });
    expect(pick(25, 0)).toEqual({ layer: "reference", index: 1 });
    expect(pick(-20, 0)).toBeUndefined();
    expect(pick(6, 0)).toBeUndefined();
  });

  it("picks near lines and points without treating a closed line as a polygon", () => {
    const line = square(-20, 20, -20, 20);
    const pick = view([
      { index: 2, lines: [line], polygonRings: [], points: [at(30, 0)], vertices: line },
    ]);
    expect(pick(21, 0)).toEqual({ layer: "reference", index: 2 });
    expect(pick(32, 0)).toEqual({ layer: "reference", index: 2 });
    expect(pick(0, 0)).toBeUndefined();
  });
});
