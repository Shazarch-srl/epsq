/**
 * The 3D view's local frame (ADR-0009): everything is drawn relative to the first batch's
 * origin, so float32 positions stay precise. Up, east and north are the axes at that origin.
 */
import type { Vec3 } from "@epsq/geometry";
import * as THREE from "three";
import type { PlanPoint } from "./sketch.ts";

export interface LocalFrame {
  /** The Earth-centred origin; undefined until the first batch fixes it. */
  readonly origin: Vec3 | undefined;
  readonly up: THREE.Vector3;
  readonly east: THREE.Vector3;
  readonly north: THREE.Vector3;
  /** Fix the origin, and the axes at it. */
  establish(origin: Vec3): void;
  /** An Earth-centred point in the frame (relative to itself before the origin is fixed). */
  local(point: Vec3): THREE.Vector3;
  /** A local point Earth-centred; undefined before the origin is fixed. */
  earth(point: THREE.Vector3): Vec3 | undefined;
  /** A local point in plan: metres east and north of the origin. */
  plan(point: THREE.Vector3): PlanPoint;
  /** The local point at plan `[x, y]`, at the level of `level`. */
  toLocal(at: PlanPoint, level: THREE.Vector3): THREE.Vector3;
}

/** A frame with no origin yet, its axes those of the scene until `establish`. */
export function createLocalFrame(): LocalFrame {
  let origin: Vec3 | undefined;
  let up = new THREE.Vector3(0, 0, 1);
  let east = new THREE.Vector3(1, 0, 0);
  let north = new THREE.Vector3(0, 1, 0);
  const plan = (point: THREE.Vector3): PlanPoint => [point.dot(east), point.dot(north)];
  return {
    get origin() {
      return origin;
    },
    get up() {
      return up;
    },
    get east() {
      return east;
    },
    get north() {
      return north;
    },
    establish(next) {
      origin = next;
      up = new THREE.Vector3(...next).normalize();
      east = new THREE.Vector3(0, 0, 1).cross(up).normalize();
      north = up.clone().cross(east);
    },
    local(point) {
      const o = origin ?? point;
      return new THREE.Vector3(point[0] - o[0], point[1] - o[1], point[2] - o[2]);
    },
    earth(point) {
      const o = origin;
      return o === undefined ? undefined : [point.x + o[0], point.y + o[1], point.z + o[2]];
    },
    plan,
    toLocal([x, y], level) {
      const [e, n] = plan(level);
      return level
        .clone()
        .addScaledVector(east, x - e)
        .addScaledVector(north, y - n);
    },
  };
}
