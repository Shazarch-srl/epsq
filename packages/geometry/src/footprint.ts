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
  | { readonly code: "too-small"; readonly area: number; readonly message: string }
  | { readonly code: "courtyard"; readonly courtyard: number; readonly message: string };

/** A checked footprint: open ring, counter-clockwise seen from above. */
export interface Footprint {
  readonly points: readonly Vec2[];
  /** Courtyards (inner rings), open and clockwise seen from above; absent when none. */
  readonly holes?: readonly (readonly Vec2[])[];
  /** The area covered, courtyards excluded (m²). */
  readonly area: number;
}

/**
 * Check and orient a footprint as drawn, with its courtyards if any. A closing point equal to
 * the first is dropped. Returns every problem found, so a drawing tool can show them all.
 */
export function toFootprint(
  drawn: readonly Vec2[],
  courtyards: readonly (readonly Vec2[])[] = [],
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
  const holes: Vec2[][] = [];
  courtyards.forEach((drawnHole, k) => {
    const problem = courtyardProblem(points, holes, drawnHole);
    const courtyard = k + 1;
    if (typeof problem === "string") {
      problems.push({
        code: "courtyard",
        courtyard,
        message: `Courtyard ${courtyard}: ${problem}`,
      });
    } else holes.push(problem);
  });
  if (problems.length > 0) return { ok: false, problems };
  const area = Math.abs(signed) - holes.reduce((sum, h) => sum + Math.abs(signedArea(h)), 0);
  return { ok: true, footprint: { points, area, ...(holes.length > 0 ? { holes } : {}) } };
}

/**
 * A courtyard as an open clockwise ring, or what is wrong with it: it must be a simple ring
 * of at least 1 m² strictly inside the outline, touching neither it nor the courtyards before.
 */
function courtyardProblem(
  outline: readonly Vec2[],
  before: readonly (readonly Vec2[])[],
  drawn: readonly Vec2[],
): Vec2[] | string {
  const open = isClosed(drawn) ? drawn.slice(0, -1) : [...drawn];
  if (open.length < 3) return "it needs at least 3 corners.";
  if (open.some((a, i) => distance(a, open[(i + 1) % open.length] as Vec2) < MIN_EDGE)) {
    return `two corners are closer than ${MIN_EDGE * 100} cm.`;
  }
  if (selfIntersection(open) !== undefined) return "its edges cross.";
  const signed = signedArea(open);
  if (Math.abs(signed) < MIN_AREA) return `it is smaller than ${MIN_AREA} m².`;
  if (ringsTouch(open, outline) || !open.every((p) => inside(p, outline))) {
    return "it must lie inside the outline without touching it.";
  }
  for (const other of before) {
    if (
      ringsTouch(open, other) ||
      inside(open[0] as Vec2, other) ||
      inside(other[0] as Vec2, open)
    ) {
      return "it overlaps or touches another courtyard.";
    }
  }
  return signed < 0 ? open : open.reverse();
}

const distance = (a: Vec2, b: Vec2) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Whether any edge of one ring touches or crosses any edge of the other. */
function ringsTouch(a: readonly Vec2[], b: readonly Vec2[]): boolean {
  const [ox, oy] = a[0] as Vec2;
  const local = (r: readonly Vec2[]) => r.map(([x, y]): Vec2 => [x - ox, y - oy]);
  const [la, lb] = [local(a), local(b)];
  return la.some((p, i) =>
    lb.some((q, j) =>
      segmentsTouch(p, la[(i + 1) % la.length] as Vec2, q, lb[(j + 1) % lb.length] as Vec2),
    ),
  );
}

/** Whether `p` lies inside `ring` (even-odd rule); points on an edge are for `ringsTouch`. */
function inside(p: Vec2, ring: readonly Vec2[]): boolean {
  let result = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as Vec2;
    const [xj, yj] = ring[j] as Vec2;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) {
      result = !result;
    }
  }
  return result;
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

/** How far from a right angle (degrees) a drawn corner may be for `squareUp` to fix it. */
export const SQUARE_UP_TOLERANCE = 25;

/**
 * The rectangle closest to a roughly rectangular 4-corner ring: same centre, edges along the
 * ring's mean direction, each side the mean of its two opposite edges. Corners stay in order.
 * Undefined when the ring has not 4 corners or one is more than SQUARE_UP_TOLERANCE off.
 */
export function squareUp(points: readonly Vec2[]): Vec2[] | undefined {
  if (points.length !== 4) return undefined;
  const edges = points.map((a, i): Vec2 => {
    const b = points[(i + 1) % 4] as Vec2;
    return [b[0] - a[0], b[1] - a[1]];
  });
  const lengths = edges.map((e) => Math.hypot(...e));
  const offRight = (u: Vec2, v: Vec2) =>
    Math.abs(
      Math.asin(
        Math.min(1, Math.abs(u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v))),
      ),
    );
  const limit = (SQUARE_UP_TOLERANCE * Math.PI) / 180;
  if (edges.some((e, i) => !(offRight(e, edges[(i + 1) % 4] as Vec2) <= limit))) return undefined;
  // Mean direction modulo 90°, weighted by length: angles ×4 make the four sides agree.
  let [sin, cos] = [0, 0];
  edges.forEach((e, i) => {
    const angle = 4 * Math.atan2(e[1], e[0]);
    sin += Math.sin(angle) * (lengths[i] ?? 0);
    cos += Math.cos(angle) * (lengths[i] ?? 0);
  });
  const phi = Math.atan2(sin, cos) / 4;
  const axes: [Vec2, Vec2] = [
    [Math.cos(phi), Math.sin(phi)],
    [-Math.sin(phi), Math.cos(phi)],
  ];
  // Each edge's axis, pointing the way the edge runs.
  const along = (e: Vec2): Vec2 => {
    const [u, v] = axes;
    const du = e[0] * u[0] + e[1] * u[1];
    const dv = e[0] * v[0] + e[1] * v[1];
    return Math.abs(du) >= Math.abs(dv)
      ? du >= 0
        ? u
        : [-u[0], -u[1]]
      : dv >= 0
        ? v
        : [-v[0], -v[1]];
  };
  const [l0, l1, l2, l3] = lengths as [number, number, number, number];
  const [d0, d1] = [along(edges[0] as Vec2), along(edges[1] as Vec2)];
  const a: Vec2 = [(d0[0] * (l0 + l2)) / 2, (d0[1] * (l0 + l2)) / 2];
  const b: Vec2 = [(d1[0] * (l1 + l3)) / 2, (d1[1] * (l1 + l3)) / 2];
  const [ox, oy] = points[0] as Vec2;
  const centre: Vec2 = [
    ox + points.reduce((sum, p) => sum + p[0] - ox, 0) / 4,
    oy + points.reduce((sum, p) => sum + p[1] - oy, 0) / 4,
  ];
  const p0: Vec2 = [centre[0] - a[0] / 2 - b[0] / 2, centre[1] - a[1] / 2 - b[1] / 2];
  return [
    p0,
    [p0[0] + a[0], p0[1] + a[1]],
    [p0[0] + a[0] + b[0], p0[1] + a[1] + b[1]],
    [p0[0] + b[0], p0[1] + b[1]],
  ];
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
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  return (
    (o1 === 0 && within(a, b, c)) ||
    (o2 === 0 && within(a, b, d)) ||
    (o3 === 0 && within(c, d, a)) ||
    (o4 === 0 && within(c, d, b))
  );
}

/** Sign of the turn a → b → c: 0 when c is within a micrometre of the line through a and b. */
function orient(a: Vec2, b: Vec2, c: Vec2): -1 | 0 | 1 {
  const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return Math.abs(cross) <= 1e-6 * distance(a, b) ? 0 : cross > 0 ? 1 : -1;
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
