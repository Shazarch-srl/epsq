import { add, cross, dot, magnitude, scale, sub, unit } from "./vector.ts";

export type Vec3 = readonly [number, number, number];

/** A planar polygon: one exterior ring and optional holes, coordinates in metres. */
export interface Polygon {
  readonly exterior: readonly Vec3[];
  readonly interiors?: readonly (readonly Vec3[])[];
}

/**
 * Unnormalised normal of a ring by Newell's method (robust for non-convex rings).
 * Accepts rings with or without the closing point repeated (GML vs CityJSON style).
 * Works relative to the first vertex to keep precision with large CRS coordinates.
 */
export function newellNormal(ring: readonly Vec3[]): Vec3 {
  const points = openRing(ring);
  const [ox, oy, oz] = points[0] ?? [0, 0, 0];
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < points.length; i++) {
    const [ax, ay, az] = points[i] as Vec3;
    const [bx, by, bz] = points[(i + 1) % points.length] as Vec3;
    const [x1, y1, z1] = [ax - ox, ay - oy, az - oz];
    const [x2, y2, z2] = [bx - ox, by - oy, bz - oz];
    x += (y1 - y2) * (z1 + z2);
    y += (z1 - z2) * (x1 + x2);
    z += (x1 - x2) * (y1 + y2);
  }
  return [x, y, z];
}

/** Which way a surface faces: within 45° of straight up or down, else to the side. */
export type Facing = "up" | "down" | "side";

/** The way a ring faces by its Newell normal; undefined when it has no area. */
export function facingOf(ring: readonly Vec3[]): Facing | undefined {
  const [x, y, z] = newellNormal(ring);
  const length = Math.hypot(x, y, z);
  if (length === 0) return undefined;
  return z / length > Math.SQRT1_2 ? "up" : z / length < -Math.SQRT1_2 ? "down" : "side";
}

/**
 * Largest distance (m) of any vertex, holes included, from the plane that fits them all best
 * (least squares, as val3dity measures it). `undefined` if the exterior has no area.
 */
export function planarityDeviation(polygon: Polygon): number | undefined {
  const start = newellNormal(polygon.exterior);
  if (magnitude(start) === 0) return undefined;
  const points = [polygon.exterior, ...(polygon.interiors ?? [])].flatMap(openRing);
  const centre = centroid(points);
  const arms = points.map((p) => sub(p, centre));
  const normal = leastSpread(arms, unit(start));
  return Math.max(...arms.map((arm) => Math.abs(dot(arm, normal))));
}

/**
 * The direction `arms` spread least along, sought from `start` by inverse iteration on their
 * matrix of moments. A ring's own normal is not enough: on a strip a few millimetres wide it
 * turns with the rounding of a corner, and puts far ends centimetres off the plane.
 */
function leastSpread(arms: readonly Vec3[], start: Vec3): Vec3 {
  const moment = (i: 0 | 1 | 2): Vec3 =>
    arms.reduce((sum, arm) => add(sum, scale(arm, arm[i])), [0, 0, 0] as Vec3);
  const [x, y, z] = [moment(0), moment(1), moment(2)];
  // The matrix's adjugate: its inverse but for a factor, and defined for a perfect plane too.
  const inverse = [cross(y, z), cross(z, x), cross(x, y)] as const;
  let normal = start;
  for (let i = 0; i < 16; i++) {
    const next: Vec3 = [dot(inverse[0], normal), dot(inverse[1], normal), dot(inverse[2], normal)];
    if (magnitude(next) === 0) return normal;
    normal = unit(next);
  }
  return normal;
}

/** The ring without its closing point, if the closing point repeats the first. */
export function openRing(ring: readonly Vec3[]): readonly Vec3[] {
  const first = ring[0];
  const last = ring[ring.length - 1];
  const closed =
    ring.length > 1 &&
    first !== undefined &&
    last !== undefined &&
    first[0] === last[0] &&
    first[1] === last[1] &&
    first[2] === last[2];
  return closed ? ring.slice(0, -1) : ring;
}

function centroid(points: readonly Vec3[]): Vec3 {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const p of points) {
    x += p[0];
    y += p[1];
    z += p[2];
  }
  return [x / points.length, y / points.length, z / points.length];
}
