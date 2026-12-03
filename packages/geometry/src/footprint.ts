/**
 * Building footprints: a simple polygon in the horizontal plane of the database CRS (metres),
 * checked and oriented before any solid is built from it (ADR-0006).
 */

export type Vec2 = readonly [number, number];

/** Shortest edge a footprint may have (m): shorter edges are digitising slips. */
export const MIN_EDGE = 0.01;
/** Smallest footprint area (m²). */
export const MIN_AREA = 1;

export type FootprintProblem =
  | { readonly code: "too-few-points"; readonly message: string }
  | { readonly code: "short-edge"; readonly index: number; readonly message: string }
  | {
      readonly code: "self-intersection";
      readonly edges: readonly [number, number];
      readonly message: string;
    }
  | { readonly code: "too-small"; readonly area: number; readonly message: string };

/** A checked footprint: open ring, counter-clockwise seen from above. */
export interface Footprint {
  readonly points: readonly Vec2[];
  readonly area: number;
}

/**
 * Check and orient a footprint as drawn. A closing point equal to the first is dropped.
 * Returns every problem found, so a drawing tool can show them all.
 */
export function toFootprint(
  drawn: readonly Vec2[],
):
  | { readonly ok: true; readonly footprint: Footprint }
  | { readonly ok: false; readonly problems: FootprintProblem[] } {
  const open = isClosed(drawn) ? drawn.slice(0, -1) : drawn;
  if (open.length < 3) {
    return {
      ok: false,
      problems: [{ code: "too-few-points", message: "A footprint needs at least 3 corners." }],
    };
  }
  const problems: FootprintProblem[] = [];
  open.forEach((a, i) => {
    const b = open[(i + 1) % open.length] as Vec2;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < MIN_EDGE) {
      problems.push({
        code: "short-edge",
        index: i,
        message: `Corners ${i + 1} and ${((i + 1) % open.length) + 1} are closer than ${MIN_EDGE * 100} cm.`,
      });
    }
  });
  const crossing = selfIntersection(open);
  if (crossing !== undefined) {
    problems.push({
      code: "self-intersection",
      edges: crossing,
      message: `Edges ${crossing[0] + 1} and ${crossing[1] + 1} cross.`,
    });
  }
  const signed = signedArea(open);
  if (Math.abs(signed) < MIN_AREA) {
    problems.push({
      code: "too-small",
      area: Math.abs(signed),
      message: `The footprint is smaller than ${MIN_AREA} m².`,
    });
  }
  if (problems.length > 0) return { ok: false, problems };
  const points = signed > 0 ? open : [...open].reverse();
  return { ok: true, footprint: { points, area: Math.abs(signed) } };
}

/** Signed area (m²), positive for counter-clockwise rings; computed near the first point. */
export function signedArea(ring: readonly Vec2[]): number {
  const [ox, oy] = ring[0] ?? [0, 0];
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i] as Vec2;
    const [bx, by] = ring[(i + 1) % ring.length] as Vec2;
    twice += (ax - ox) * (by - oy) - (bx - ox) * (ay - oy);
  }
  return twice / 2;
}

/** Whether a footprint is a rectangle: 4 corners, each within 1° of a right angle. */
export function isRectangle(points: readonly Vec2[]): boolean {
  if (points.length !== 4) return false;
  return points.every((b, i) => {
    const a = points[(i + 3) % 4] as Vec2;
    const c = points[(i + 1) % 4] as Vec2;
    const u: Vec2 = [a[0] - b[0], a[1] - b[1]];
    const v: Vec2 = [c[0] - b[0], c[1] - b[1]];
    const cos = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v));
    return Math.abs(cos) < Math.sin(Math.PI / 180);
  });
}

/** What a point snapped to, for the drawing tool to show. */
export type Snap =
  | { readonly kind: "vertex"; readonly point: Vec2 }
  | { readonly kind: "edge"; readonly point: Vec2 }
  | { readonly kind: "none"; readonly point: Vec2 };

/**
 * Snap a point to the nearest vertex within `tolerance` (m), else to the nearest point on an
 * edge within `tolerance`, else leave it. Vertices win so corners meet exactly.
 */
export function snap(
  point: Vec2,
  edges: readonly (readonly [Vec2, Vec2])[],
  tolerance: number,
): Snap {
  let best: { distance: number; point: Vec2 } | undefined;
  for (const vertex of edges.flat()) {
    const distance = Math.hypot(vertex[0] - point[0], vertex[1] - point[1]);
    if (distance <= tolerance && (best === undefined || distance < best.distance)) {
      best = { distance, point: vertex };
    }
  }
  if (best !== undefined) return { kind: "vertex", point: best.point };
  for (const [a, b] of edges) {
    const nearest = nearestOnSegment(point, a, b);
    const distance = Math.hypot(nearest[0] - point[0], nearest[1] - point[1]);
    if (distance <= tolerance && (best === undefined || distance < best.distance)) {
      best = { distance, point: nearest };
    }
  }
  return best === undefined ? { kind: "none", point } : { kind: "edge", point: best.point };
}

function nearestOnSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length2 = dx * dx + dy * dy;
  if (length2 === 0) return a;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2));
  return [a[0] + t * dx, a[1] + t * dy];
}

/** The first pair of non-adjacent edges of an open ring that touch or cross, if any. */
export function selfIntersection(ring: readonly Vec2[]): [number, number] | undefined {
  const [ox, oy] = ring[0] as Vec2;
  const local = ring.map(([x, y]): Vec2 => [x - ox, y - oy]);
  const n = local.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      if (adjacent) continue;
      const a = local[i] as Vec2;
      const b = local[(i + 1) % n] as Vec2;
      const c = local[j] as Vec2;
      const d = local[(j + 1) % n] as Vec2;
      if (segmentsTouch(a, b, c, d)) return [i, j];
    }
  }
  return undefined;
}

function segmentsTouch(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (
    (o1 === 0 && within(a, b, c)) ||
    (o2 === 0 && within(a, b, d)) ||
    (o3 === 0 && within(c, d, a)) ||
    (o4 === 0 && within(c, d, b))
  );
}

/** Sign of the turn a → b → c, with a tolerance of 1 mm² so near-collinear counts as 0. */
function orient(a: Vec2, b: Vec2, c: Vec2): -1 | 0 | 1 {
  const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return Math.abs(cross) < 1e-6 ? 0 : cross > 0 ? 1 : -1;
}

/** Whether collinear point p lies on segment a–b. */
const within = (a: Vec2, b: Vec2, p: Vec2) =>
  Math.min(a[0], b[0]) - 1e-9 <= p[0] &&
  p[0] <= Math.max(a[0], b[0]) + 1e-9 &&
  Math.min(a[1], b[1]) - 1e-9 <= p[1] &&
  p[1] <= Math.max(a[1], b[1]) + 1e-9;

const isClosed = (ring: readonly Vec2[]) => {
  const first = ring[0];
  const last = ring[ring.length - 1];
  return ring.length > 1 && first?.[0] === last?.[0] && first?.[1] === last?.[1];
};
