/** Arithmetic on points and directions in space: one copy for every module that needs it. */
import type { Vec3 } from "./planarity.ts";

/** The sum of two vectors. */
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
/** `a` minus `b`: the direction from `b` to `a`. */
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** `a` stretched by `k`. */
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
/** The dot product of two vectors. */
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** The cross product of two vectors, square to both. */
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** The length of a vector. */
export const magnitude = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
/** The vector of length 1 pointing as `a` does; `a` must not be zero. */
export const unit = (a: Vec3): Vec3 => scale(a, 1 / magnitude(a));

/** The straight-line distance between two points, in their units. */
export function distance(a: Vec3, b: Vec3): number {
  return magnitude(sub(a, b));
}
