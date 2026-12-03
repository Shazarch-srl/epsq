import earcut from "earcut";
import { newellNormal, openRing, type Polygon, type Vec3 } from "./planarity.ts";

/** Triangles of a planar polygon, wound counter-clockwise around the polygon's normal. */
export interface Triangulation {
  /** Open exterior ring, then open interior rings. */
  readonly vertices: readonly Vec3[];
  /** Three indices into `vertices` per triangle. */
  readonly indices: readonly number[];
  /** Unit normal (Newell), or `undefined` when the polygon has no area. */
  readonly normal: Vec3 | undefined;
}

/**
 * Triangulate a planar polygon with holes: project on the axis plane most aligned with its
 * normal, then ear-clip in 2D. Coordinates are taken relative to the first vertex for precision.
 */
export function triangulate(polygon: Polygon): Triangulation {
  const rings = [polygon.exterior, ...(polygon.interiors ?? [])].map(openRing);
  const vertices = rings.flat();
  const [nx, ny, nz] = newellNormal(rings[0] ?? []);
  const length = Math.hypot(nx, ny, nz);
  const origin = vertices[0];
  if (length === 0 || origin === undefined || vertices.length < 3) {
    return { vertices, indices: [], normal: undefined };
  }
  const normal: Vec3 = [nx / length, ny / length, nz / length];

  const abs = normal.map(Math.abs);
  const drop = abs.indexOf(Math.max(...abs));
  const [u, v] =
    drop === 0 ? ([1, 2] as const) : drop === 1 ? ([2, 0] as const) : ([0, 1] as const);
  const flat = vertices.flatMap((p) => [p[u] - origin[u], p[v] - origin[v]]);

  const holes: number[] = [];
  let offset = 0;
  for (const ring of rings.slice(0, -1)) {
    offset += ring.length;
    holes.push(offset);
  }
  const indices = earcut(flat, holes, 2);

  // earcut's winding follows the 2D projection; flip all triangles if it opposes the normal.
  const [a, b, c] = indices.slice(0, 3).map((i) => vertices[i] as Vec3); // indices < vertices.length
  if (a !== undefined && b !== undefined && c !== undefined && dot(cross(a, b, c), normal) < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      [indices[i + 1], indices[i + 2]] = [indices[i + 2] as number, indices[i + 1] as number];
    }
  }
  return { vertices, indices, normal };
}

const cross = (a: Vec3, b: Vec3, c: Vec3): Vec3 => {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
