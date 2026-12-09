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
 * Largest distance (m) of any vertex, holes included, from the plane through the exterior
 * centroid with the exterior's Newell normal. `undefined` if the exterior has no area.
 */
export function planarityDeviation(polygon: Polygon): number | undefined {
  const exterior = openRing(polygon.exterior);
  const [nx, ny, nz] = newellNormal(exterior);
  const length = Math.hypot(nx, ny, nz);
  if (length === 0) return undefined;

  const [cx, cy, cz] = centroid(exterior);
  const unit: Vec3 = [nx / length, ny / length, nz / length];
  const rings = [exterior, ...(polygon.interiors ?? [])];

  let max = 0;
  for (const ring of rings) {
    for (const [x, y, z] of ring) {
      const distance = Math.abs((x - cx) * unit[0] + (y - cy) * unit[1] + (z - cz) * unit[2]);
      if (distance > max) max = distance;
    }
  }
  return max;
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
