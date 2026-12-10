/**
 * How an image lies on a plane (ADR-0022): the map from points on a surface's plane to the
 * image's pixels that matched points give. Two give a similarity (a rectified image: scale,
 * turn, shift), three an affine map, four or more a homography, which also rectifies a photo
 * taken at an angle. Image rows grow downwards; plane coordinates grow upwards.
 */
import type { Vec2 } from "./footprint.ts";
import type { Ray } from "./openings.ts";
import type { Vec3 } from "./planarity.ts";
import { add, cross, dot, magnitude, scale, sub, unit } from "./vector.ts";

/** A 3 × 3 matrix, row by row, acting on [x, y, 1]. */
export type ImageMap = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface MatchedPoint {
  /** On the surface's plane, in metres. */
  readonly plane: Vec2;
  /** In the image: column and row, in pixels. */
  readonly image: Vec2;
}

/** The map the points give, by least squares beyond the fewest; undefined when degenerate. */
export function fitImageMap(points: readonly MatchedPoint[]): ImageMap | undefined {
  if (points.length < 2) return undefined;
  // Rows grow downwards: fit to (column, -row), so no fit needs a reflection, then flip back.
  const flipped = points.map(({ plane, image }) => ({
    plane,
    image: [image[0], -image[1]] as Vec2,
  }));
  const fit =
    points.length === 2
      ? similarity(flipped)
      : points.length === 3
        ? affine(flipped)
        : homography(flipped);
  if (fit === undefined || !fit.every(Number.isFinite)) return undefined;
  const [a, b, c, d, e, f, g, h, i] = fit;
  return [a, b, c, -d, -e, -f, g, h, i];
}

/** Where `map` takes a point; undefined beyond its horizon. */
export function applyImageMap(map: ImageMap, [x, y]: Vec2): Vec2 | undefined {
  const [a, b, c, d, e, f, g, h, i] = map;
  const w = g * x + h * y + i;
  if (Math.abs(w) < 1e-12) return undefined;
  return [(a * x + b * y + c) / w, (d * x + e * y + f) / w];
}

/** The map back, from the image to the plane; undefined when it has none. */
export function invertImageMap(map: ImageMap): ImageMap | undefined {
  const [a, b, c, d, e, f, g, h, i] = map;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-18) return undefined;
  return [
    A / det,
    -(b * i - c * h) / det,
    (b * f - c * e) / det,
    B / det,
    (a * i - c * g) / det,
    -(a * f - c * d) / det,
    C / det,
    -(a * h - b * g) / det,
    (a * e - b * d) / det,
  ];
}

/**
 * A plane an image lies on: x along it horizontally (east where it lies flat), y up it, and
 * its normal towards whoever looks at its front, so that an image seen from there is not
 * mirrored.
 */
export interface PlaneFrame {
  readonly origin: Vec3;
  readonly x: Vec3;
  readonly y: Vec3;
  readonly normal: Vec3;
}

/**
 * The frame of a surface's plane, from its corners and the side it faces (its normal, roughly);
 * undefined when the corners do not lie on one plane within 5 cm, or 1% of the surface's size.
 * `up` is the vertical there; all three are in the same Cartesian frame.
 */
export function planeFrameOf(
  corners: readonly Vec3[],
  facing: Vec3,
  up: Vec3,
): PlaneFrame | undefined {
  const [first] = corners;
  if (first === undefined || corners.length < 3) return undefined;
  const centre = scale(
    corners.reduce((s, p) => add(s, p), [0, 0, 0] as Vec3),
    1 / corners.length,
  );
  // The widest pair of spans from the centre gives the plane's normal.
  let normal: Vec3 = [0, 0, 0];
  const step = Math.max(1, Math.floor(corners.length / 64));
  for (let i = 0; i < corners.length; i += step) {
    for (let j = i + step; j < corners.length; j += step) {
      const n = cross(sub(corners[i] as Vec3, centre), sub(corners[j] as Vec3, centre));
      if (magnitude(n) > magnitude(normal)) normal = n;
    }
  }
  if (magnitude(normal) < 1e-9) return undefined;
  normal = unit(dot(normal, facing) < 0 ? scale(normal, -1) : normal);
  const size = Math.max(...corners.map((p) => magnitude(sub(p, centre))));
  const tolerance = Math.max(0.05, 0.01 * size);
  if (corners.some((p) => Math.abs(dot(sub(p, centre), normal)) > tolerance)) return undefined;
  const vertical = unit(up);
  let x = cross(vertical, normal);
  if (magnitude(x) < 0.1) {
    // Lying flat: x points east, as on a map.
    x = cross([0, 0, 1], vertical);
    x = sub(x, scale(normal, dot(x, normal)));
    if (magnitude(x) < 1e-9) x = cross(normal, [1, 0, 0]);
  }
  x = unit(x);
  return { origin: first, x, y: cross(normal, x), normal };
}

/** A point's coordinates on the plane, in metres, after moving it onto the plane. */
export function onPlane(frame: PlaneFrame, point: Vec3): Vec2 {
  const d = sub(point, frame.origin);
  return [dot(d, frame.x), dot(d, frame.y)];
}

/** The point at coordinates on the plane. */
export function offPlane(frame: PlaneFrame, [u, v]: Vec2): Vec3 {
  return add(frame.origin, add(scale(frame.x, u), scale(frame.y, v)));
}

/** How far (m) from a plane a picked point may be and still be on it: a corner snapped to. */
const ON_PLANE = 0.05;

/**
 * The point a click gives on a plane: the point picked under the pointer when it lies on the
 * plane (a corner snapped to, or the surface itself), otherwise where the line of sight meets
 * the plane, so a click that lands on the ground below a wall or just past its edge still finds
 * the wall. Undefined when the line of sight runs along the plane or meets it behind.
 */
export function pickOnPlane(
  frame: PlaneFrame,
  sight: Ray,
  picked: Vec3 | undefined,
): Vec3 | undefined {
  if (picked !== undefined && Math.abs(dot(sub(picked, frame.origin), frame.normal)) <= ON_PLANE) {
    return picked;
  }
  const along = dot(sight.direction, frame.normal);
  if (Math.abs(along) < 1e-9) return undefined;
  const t = dot(sub(frame.origin, sight.origin), frame.normal) / along;
  return t > 0 ? add(sight.origin, scale(sight.direction, t)) : undefined;
}

/**
 * A grid over an image of `width` × `height` pixels, each node where the map puts it on the
 * plane, with texture coordinates (v up from the image's bottom) and triangles; fine enough
 * that a photo taken at an angle is straightened within a pixel or so. Undefined when part of
 * the image would lie beyond the plane's horizon.
 */
export function imageOnPlane(
  map: ImageMap,
  width: number,
  height: number,
  cells = 16,
): { plane: Vec2[]; uvs: number[]; indices: number[] } | undefined {
  const back = invertImageMap(map);
  if (back === undefined) return undefined;
  const plane: Vec2[] = [];
  const uvs: number[] = [];
  for (let j = 0; j <= cells; j++) {
    for (let i = 0; i <= cells; i++) {
      const [s, t] = [i / cells, j / cells];
      const at = applyImageMap(back, [s * width, t * height]);
      if (at === undefined || !at.every(Number.isFinite)) return undefined;
      plane.push(at);
      uvs.push(s, 1 - t);
    }
  }
  // Every node must lie on the same side of the horizon, or the image folds over it.
  const [g, h, i] = map.slice(6) as [number, number, number];
  const sides = plane.map(([x, y]) => Math.sign(g * x + h * y + i));
  if (sides.some((side) => side !== sides[0])) return undefined;
  const indices: number[] = [];
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const a = j * (cells + 1) + i;
      indices.push(a, a + cells + 1, a + 1, a + 1, a + cells + 1, a + cells + 2);
    }
  }
  return { plane, uvs, indices };
}

/** How far, on the plane, each matched point is from where the map puts its pixel. */
export function residuals(map: ImageMap, points: readonly MatchedPoint[]): number[] {
  const back = invertImageMap(map);
  return points.map(({ plane, image }) => {
    const at = back === undefined ? undefined : applyImageMap(back, image);
    return at === undefined
      ? Number.POSITIVE_INFINITY
      : Math.hypot(at[0] - plane[0], at[1] - plane[1]);
  });
}

function similarity(points: readonly MatchedPoint[]): ImageMap | undefined {
  const [p, q] = points as [MatchedPoint, MatchedPoint];
  const [dx, dy] = [q.plane[0] - p.plane[0], q.plane[1] - p.plane[1]];
  const [du, dv] = [q.image[0] - p.image[0], q.image[1] - p.image[1]];
  const length2 = dx * dx + dy * dy;
  if (length2 < 1e-12 || du * du + dv * dv < 1e-12) return undefined;
  // u + iv = (a + ib)(x + iy) + t: a complex ratio.
  const a = (du * dx + dv * dy) / length2;
  const b = (dv * dx - du * dy) / length2;
  return [
    a,
    -b,
    p.image[0] - (a * p.plane[0] - b * p.plane[1]),
    b,
    a,
    p.image[1] - (b * p.plane[0] + a * p.plane[1]),
    0,
    0,
    1,
  ];
}

function affine(points: readonly MatchedPoint[]): ImageMap | undefined {
  const rows = points.map(({ plane: [x, y] }) => [x, y, 1]);
  const u = leastSquares(
    rows,
    points.map((p) => p.image[0]),
  );
  const v = leastSquares(
    rows,
    points.map((p) => p.image[1]),
  );
  if (u === undefined || v === undefined) return undefined;
  return [u[0] ?? 0, u[1] ?? 0, u[2] ?? 0, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, 0, 0, 1];
}

/** A homography by least squares on points moved to their centroid and scaled (Hartley). */
function homography(points: readonly MatchedPoint[]): ImageMap | undefined {
  const plane = normaliser(points.map((p) => p.plane));
  const image = normaliser(points.map((p) => p.image));
  if (plane === undefined || image === undefined) return undefined;
  const rows: number[][] = [];
  const values: number[] = [];
  for (const point of points) {
    const [x, y] = plane.apply(point.plane);
    const [u, v] = image.apply(point.image);
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]);
    values.push(u, v);
  }
  const h = leastSquares(rows, values);
  if (h === undefined) return undefined;
  const normalised: ImageMap = [
    h[0] ?? 0,
    h[1] ?? 0,
    h[2] ?? 0,
    h[3] ?? 0,
    h[4] ?? 0,
    h[5] ?? 0,
    h[6] ?? 0,
    h[7] ?? 0,
    1,
  ];
  const back = invertImageMap(image.matrix);
  return back === undefined ? undefined : multiply(multiply(back, normalised), plane.matrix);
}

/** Moves points to their centroid and scales them to a mean distance of √2. */
function normaliser(points: readonly Vec2[]) {
  const cx = points.reduce((s, p) => s + p[0], 0) / points.length;
  const cy = points.reduce((s, p) => s + p[1], 0) / points.length;
  const mean = points.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / points.length;
  if (mean < 1e-12) return undefined;
  const k = Math.SQRT2 / mean;
  const matrix: ImageMap = [k, 0, -k * cx, 0, k, -k * cy, 0, 0, 1];
  return { matrix, apply: ([x, y]: Vec2): Vec2 => [k * (x - cx), k * (y - cy)] };
}

function multiply(m: ImageMap, n: ImageMap): ImageMap {
  const at = (r: number, c: number) =>
    (m[3 * r] as number) * (n[c] as number) +
    (m[3 * r + 1] as number) * (n[3 + c] as number) +
    (m[3 * r + 2] as number) * (n[6 + c] as number);
  return [at(0, 0), at(0, 1), at(0, 2), at(1, 0), at(1, 1), at(1, 2), at(2, 0), at(2, 1), at(2, 2)];
}

/** Least squares `rows · x = values` through the normal equations; undefined when singular. */
export function leastSquares(
  rows: readonly number[][],
  values: readonly number[],
): number[] | undefined {
  const n = rows[0]?.length ?? 0;
  const a = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) =>
      rows.reduce(
        (s, row, k) => s + (row[i] ?? 0) * (j === n ? (values[k] ?? 0) : (row[j] ?? 0)),
        0,
      ),
    ),
  );
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(a[r]?.[col] ?? 0) > Math.abs(a[pivot]?.[col] ?? 0)) pivot = r;
    }
    const top = a[pivot] as number[];
    if (Math.abs(top[col] ?? 0) < 1e-12) return undefined;
    [a[col], a[pivot]] = [top, a[col] as number[]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const row = a[r] as number[];
      const k = (row[col] ?? 0) / (top[col] ?? 1);
      for (let j = col; j <= n; j++) row[j] = (row[j] ?? 0) - k * (top[j] ?? 0);
    }
  }
  return a.map((row, i) => (row[n] ?? 0) / (row[i] ?? 1));
}
