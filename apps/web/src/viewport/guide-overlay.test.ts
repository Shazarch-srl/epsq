import * as THREE from "three";
import { expect, it } from "vitest";
import { createGuideOverlay } from "./guide-overlay.ts";

it("picks the visible guide in perspective on the slope, beyond its edge and after hiding it", () => {
  const overlay = createGuideOverlay(1);
  const frame = {
    east: new THREE.Vector3(1, 0, 0),
    north: new THREE.Vector3(0, 1, 0),
    up: new THREE.Vector3(0, 0, 1),
  };
  const camera = new THREE.PerspectiveCamera(42, 4 / 3, 0.5, 800);
  camera.position.set(6, -32, 24);
  camera.lookAt(0, 0, 2);
  camera.updateMatrixWorld();
  const size = new THREE.Vector2(800, 600);
  const geometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-10, -5, 5),
    new THREE.Vector3(10, -5, 9),
    new THREE.Vector3(10, 5, 9),
    new THREE.Vector3(-10, 5, 5),
  ]);
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.Mesh(geometry, material);
  const guides = [{ through: [0, 0], along: [1, 0] }] as const;
  const pick = (x: number, z: number, occluded = false) => {
    const projected = new THREE.Vector3(x, 0, z).project(camera);
    return overlay.snap({
      camera,
      size,
      pointer: new THREE.Vector2((projected.x + 1) * 400, (1 - projected.y) * 300),
      radius: 12,
      occluded: () => occluded,
      tolerance: () => 0.5,
      nearbyLines: () => [],
    });
  };
  overlay.setTerrain([mesh]);
  expect(overlay.show(guides, 0, frame)).toBe("mixed");
  const slope = pick(6, 8.26);
  expect(slope?.draped).toBe(true);
  expect(slope?.at.x).toBeCloseTo(6, 6);
  expect(slope?.at.z).toBeCloseTo(8.26, 6);
  expect(pick(6, 8.26, true)).toBeUndefined();
  expect(pick(10, 9.06)?.at.x).toBeCloseTo(10, 6);
  expect(pick(12, 0)?.draped).toBe(false);
  overlay.setTerrain([]);
  expect(overlay.show(guides, 0, frame)).toBe("plane");
  expect(pick(6, 0)?.at.toArray()).toEqual([expect.closeTo(6, 6), 0, 0]);
  overlay.dispose();
  geometry.dispose();
  material.dispose();
});
