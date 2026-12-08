import type { Vec3 } from "@epsq/geometry";
import * as THREE from "three";
import { expect, it } from "vitest";
import { type ContactSide, sharedPartSide } from "../part-contact.ts";
import { partSideHits } from "./part-side-overlay.ts";
import { screenPoint } from "./screen-segment.ts";

const sideAt = (part: string, z: number) => {
  const ends = [
    [-12, 0, z],
    [12, 0, z],
  ] as const satisfies readonly [Vec3, Vec3];
  const side: ContactSide = { id: `${part}-south`, part, ends, label: part };
  return { side, edge: ends.map((p) => new THREE.Vector3(...p)) as [THREE.Vector3, THREE.Vector3] };
};
const low = sideAt("Lower wing", 1498);
const high = sideAt("Upper wing", 1502.123);
const radius = 12;

function viewFrom(position: THREE.Vector3) {
  const camera = new THREE.PerspectiveCamera(42, 4 / 3, 0.1, 200);
  camera.position.copy(position);
  camera.lookAt(0, 0, 1500);
  camera.updateMatrixWorld();
  return { camera, size: new THREE.Vector2(800, 600) };
}

it("offers both stored elevations where the base edges coincide in plan view", () => {
  const view = viewFrom(new THREE.Vector3(0, 0, 1540));
  const pointer = new THREE.Vector2(400, 300);
  const hits = partSideHits([low, high], { ...view, pointer, radius, occluded: () => false });
  expect(new Set(hits.map((hit) => [hit.side.part, hit.crs[2]].join(" ")))).toEqual(
    new Set(["Lower wing 1498", "Upper wing 1502.123"]),
  );
});

it("keeps the second click on the chosen part even when the lower edge is nearer on screen", () => {
  const view = viewFrom(new THREE.Vector3(0, 0, 1540));
  const first = { side: high.side, crs: [-5, 0, 1502.123] as const };
  const pointer = screenPoint(new THREE.Vector3(5, 0, 1498), view);
  if (pointer === undefined) throw new Error("The edge must be in view");
  const hits = partSideHits([low, high], {
    ...view,
    first,
    pointer,
    radius,
    occluded: () => false,
  });
  expect(hits).toHaveLength(1);
  const second = hits[0];
  if (second === undefined) throw new Error("Expected a second contact vertex");
  expect(second.crs[2]).toBe(1502.123);
  expect(sharedPartSide([first, second])).toBe(high.side);
});

it("uses the edge under the pointer when the upper and lower edges separate in an oblique view", () => {
  const view = viewFrom(new THREE.Vector3(10, -28, 1530));
  const pointer = screenPoint(new THREE.Vector3(2, 0, 1498), view);
  if (pointer === undefined) throw new Error("The edge must be in view");
  const hits = partSideHits([low, high], { ...view, pointer, radius, occluded: () => false });
  expect(hits).toHaveLength(1);
  expect(hits[0]?.side).toBe(low.side);
});

it("confirms the second side when the first vertex is at a junction of two sides", () => {
  const adjacent: ContactSide = {
    ...high.side,
    id: "upper-east",
    ends: [
      [12, 0, 1502.123],
      [12, 8, 1502.123],
    ],
  };
  expect(
    sharedPartSide([
      { side: high.side, crs: [12, 0, 1502.123] },
      { side: adjacent, crs: [12, 3, 1502.123] },
    ]),
  ).toBe(adjacent);
});

it("leaves the shared side unset across two parts at different levels", () => {
  expect(
    sharedPartSide([
      { side: low.side, crs: [-5, 0, 1498] },
      { side: high.side, crs: [5, 0, 1502.123] },
    ]),
  ).toBeUndefined();
});
