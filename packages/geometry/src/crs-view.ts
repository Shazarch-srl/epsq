/**
 * A place of the database CRS as the 3D view shows it: over a building's extent the transform
 * PostGIS does is affine to about a millimetre, so what a drag moves can be placed and read
 * back without asking the server at every step. What is kept still goes through PostGIS.
 */
import type { Vec3 } from "./planarity.ts";
import { add, cross, dot, scale, sub } from "./vector.ts";

export interface CrsView {
  /** The place in the database CRS, and Earth-centred. */
  readonly at: Vec3;
  readonly origin: Vec3;
  /** Where one unit along each axis of the CRS goes, Earth-centred. */
  readonly axes: readonly [Vec3, Vec3, Vec3];
}

/** How far along each axis the transform is sampled, in units of the CRS. */
const SAMPLE = 10;

/** The points whose Earth-centred places give the view of a place: itself and one along each axis. */
export const crsViewPoints = (at: Vec3): Vec3[] => [
  at,
  add(at, [SAMPLE, 0, 0]),
  add(at, [0, SAMPLE, 0]),
  add(at, [0, 0, SAMPLE]),
];

/** The view of a place from its `crsViewPoints` transformed to EPSG:4978. */
export function crsView(at: Vec3, [origin, x, y, z]: readonly Vec3[]): CrsView {
  if (origin === undefined || x === undefined || y === undefined || z === undefined) {
    throw new Error("The view of a place needs its four points");
  }
  const axis = (p: Vec3) => scale(sub(p, origin), 1 / SAMPLE);
  return { at, origin, axes: [axis(x), axis(y), axis(z)] };
}

/** A point of the database CRS, Earth-centred. */
export function toCrsView(view: CrsView, point: Vec3): Vec3 {
  const [dx, dy, dz] = sub(point, view.at);
  const [x, y, z] = view.axes;
  return add(view.origin, add(scale(x, dx), add(scale(y, dy), scale(z, dz))));
}

/** An Earth-centred point, in the database CRS. */
export function fromCrsView(view: CrsView, point: Vec3): Vec3 {
  const d = sub(point, view.origin);
  const [x, y, z] = view.axes;
  const volume = dot(x, cross(y, z));
  return add(view.at, [
    dot(d, cross(y, z)) / volume,
    dot(d, cross(z, x)) / volume,
    dot(d, cross(x, y)) / volume,
  ]);
}
