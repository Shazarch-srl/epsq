import earcut, { refine } from "earcut";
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
 * normal, ear-clip in 2D, then flip edges towards the constrained Delaunay triangulation, which
 * has no sliver the polygon does not force. Coordinates are taken relative to the first vertex
 * for precision.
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
  refine(indices, flat, 2);

  // earcut winds every triangle alike in the projection, whatever the ring does; seen from
  // behind the normal that is the wrong way round. No triangle is asked: one may be a sliver
  // whose own direction is noise.
  if (normal[drop as 0 | 1 | 2] < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      [indices[i + 1], indices[i + 2]] = [indices[i + 2] as number, indices[i + 1] as number];
    }
  }
  return { vertices, indices, normal };
}
