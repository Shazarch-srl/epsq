/** Plan geometry of an outline being drawn: (east, north) in metres, engine-free. */
export type PlanPoint = readonly [number, number];

/**
 * Where the next corner goes with Shift held: from `last`, along the last edge (`before` →
 * `last`) or across it at a right angle, whichever is nearer to `pointer`. With no last edge,
 * east–west or north–south.
 */
export function squareTo(
  last: PlanPoint,
  before: PlanPoint | undefined,
  pointer: PlanPoint,
): PlanPoint {
  const length = before === undefined ? 0 : Math.hypot(last[0] - before[0], last[1] - before[1]);
  const along: PlanPoint =
    before === undefined || length === 0
      ? [1, 0]
      : [(last[0] - before[0]) / length, (last[1] - before[1]) / length];
  const across: PlanPoint = [-along[1], along[0]];
  const offset: PlanPoint = [pointer[0] - last[0], pointer[1] - last[1]];
  const a = offset[0] * along[0] + offset[1] * along[1];
  const b = offset[0] * across[0] + offset[1] * across[1];
  const [d, k] = Math.abs(a) >= Math.abs(b) ? [along, a] : [across, b];
  return [last[0] + d[0] * k, last[1] + d[1] * k];
}

/** Area enclosed by an outline (closed implicitly), in square metres. */
export function planArea(points: readonly PlanPoint[]): number {
  let twice = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length] ?? p;
    twice += p[0] * q[1] - q[0] * p[1];
  });
  return Math.abs(twice) / 2;
}

/**
 * Whether the edge from the last corner to `next` would cross an earlier edge of the outline
 * (the one it starts from aside), so the outline would no longer be simple.
 */
export function crossesOutline(corners: readonly PlanPoint[], next: PlanPoint): boolean {
  const last = corners.at(-1);
  if (last === undefined) return false;
  for (let i = 0; i + 2 < corners.length; i++) {
    const a = corners[i];
    const b = corners[i + 1];
    // Closing on the first corner touches its first edge, which is no crossing.
    const closing = i === 0 && next[0] === a?.[0] && next[1] === a?.[1];
    if (a !== undefined && b !== undefined && !closing && segmentsCross(a, b, last, next)) {
      return true;
    }
  }
  return false;
}

/** Whether two edges of a closed outline cross. */
export function crossesItself(outline: readonly PlanPoint[]): boolean {
  const edges = outline.map((p, i) => [p, outline[(i + 1) % outline.length] ?? p] as const);
  return edges.some(([a, b], i) => edges.slice(i + 1).some(([c, d]) => segmentsCross(a, b, c, d)));
}

/** Proper crossing of two segments (touching at an end does not count). */
function segmentsCross(a: PlanPoint, b: PlanPoint, c: PlanPoint, d: PlanPoint): boolean {
  const side = (p: PlanPoint, q: PlanPoint, r: PlanPoint) =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/** A segment in plan, e.g. a facade seen from above. */
export type PlanSegment = readonly [PlanPoint, PlanPoint];

/**
 * The facade line of a wall triangle seen from above: its two corners furthest apart in plan,
 * or undefined when it is shorter than 10 cm (a sliver, or a wall seen end on).
 */
function facadeOf(a: PlanPoint, b: PlanPoint, c: PlanPoint): PlanSegment | undefined {
  const pairs: PlanSegment[] = [
    [a, b],
    [b, c],
    [c, a],
  ];
  const length = ([p, q]: PlanSegment) => Math.hypot(q[0] - p[0], q[1] - p[1]);
  const longest = pairs.reduce((best, pair) => (length(pair) > length(best) ? pair : best));
  return length(longest) < 0.1 ? undefined : longest;
}

/** A triangle is part of a wall when its normal is this close to level (sine of the tilt). */
const WALL_TILT = 0.2;

/**
 * The facades of a mesh seen from above: the plan line of each wall triangle, told from roofs
 * and grounds by its level normal (against `up`), not by its class. `toPlan` places a vertex.
 */
export function facadesOf(
  mesh: { readonly normals: Float32Array; readonly indices: Uint32Array },
  up: readonly [number, number, number],
  toPlan: (vertex: number) => PlanPoint,
): PlanSegment[] {
  const { normals, indices } = mesh;
  const facades: PlanSegment[] = [];
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const [a, b, c] = [indices[t] ?? 0, indices[t + 1] ?? 0, indices[t + 2] ?? 0];
    const level =
      (normals[3 * a] ?? 0) * up[0] +
      (normals[3 * a + 1] ?? 0) * up[1] +
      (normals[3 * a + 2] ?? 0) * up[2];
    if (Math.abs(level) > WALL_TILT) continue;
    const facade = facadeOf(toPlan(a), toPlan(b), toPlan(c));
    if (facade !== undefined) facades.push(facade);
  }
  return facades;
}

/** The segment nearest `point` within `radius` metres, if any. */
export function segmentNear(
  point: PlanPoint,
  segments: readonly PlanSegment[],
  radius: number,
): PlanSegment | undefined {
  let best: { distance: number; segment: PlanSegment } | undefined;
  for (const segment of segments) {
    const distance = distanceToSegment(point, segment);
    if (distance <= radius && (best === undefined || distance < best.distance)) {
      best = { distance, segment };
    }
  }
  return best?.segment;
}

/** Keep the nearby plan snap targets, drawing coincident corners and edges only once. */
export function snapTracesNear(
  at: PlanPoint,
  radius: number,
  targets: { readonly corners: readonly PlanPoint[]; readonly edges: readonly PlanSegment[] },
): { corners: PlanPoint[]; edges: PlanSegment[] } {
  const corners = new Map<string, PlanPoint>();
  const edges = new Map<string, PlanSegment>();
  for (const p of targets.corners) {
    if (Math.hypot(p[0] - at[0], p[1] - at[1]) <= radius) corners.set(p.join(","), p);
  }
  for (const edge of targets.edges) {
    if (distanceToSegment(at, edge) <= radius) {
      edges.set(
        edge
          .map((p) => p.join(","))
          .sort()
          .join("/"),
        edge,
      );
    }
  }
  return { corners: [...corners.values()], edges: [...edges.values()] };
}

/**
 * The direction (unit vector) of the facade nearest `point` within `radius` metres, for the
 * first edge to run along the street front; undefined when none is that near.
 */
export function facadeNear(
  point: PlanPoint,
  facades: readonly PlanSegment[],
  radius: number,
): PlanPoint | undefined {
  const facade = segmentNear(point, facades, radius);
  return facade === undefined ? undefined : directionOf(facade);
}

/** A guide: an unending line in plan, through a point, along a unit direction. */
export interface Guide {
  readonly through: PlanPoint;
  readonly along: PlanPoint;
}

/**
 * A guide along `line`, or parallel to it `distance` metres away on the side `pointer` is
 * ("3 m behind the street front").
 */
export function guideFrom(line: PlanSegment, pointer: PlanPoint, distance: number): Guide {
  const [a] = line;
  const along = directionOf(line);
  const across: PlanPoint = [-along[1], along[0]];
  const side = (pointer[0] - a[0]) * across[0] + (pointer[1] - a[1]) * across[1] < 0 ? -1 : 1;
  return {
    through: [a[0] + across[0] * distance * side, a[1] + across[1] * distance * side],
    along,
  };
}

/**
 * Where a point snaps on the guides, within `tolerance` metres: to where a guide crosses
 * another or one of `lines` (facades, drawn edges), else onto the nearest guide.
 */
export function snapToGuides(
  point: PlanPoint,
  guides: readonly Guide[],
  lines: readonly PlanSegment[],
  tolerance: number,
): { readonly kind: "crossing" | "guide"; readonly point: PlanPoint } | undefined {
  const crossings: PlanPoint[] = [];
  guides.forEach((g, i) => {
    for (const h of guides.slice(i + 1)) {
      const at = crossing(g, h.through, h.along);
      if (at !== undefined) crossings.push(at.point);
    }
    for (const [a, b] of lines) {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length === 0) continue;
      const at = crossing(g, a, [(b[0] - a[0]) / length, (b[1] - a[1]) / length]);
      if (at !== undefined && at.t >= 0 && at.t <= length) crossings.push(at.point);
    }
  });
  const near = nearest(point, crossings, tolerance);
  if (near !== undefined) return { kind: "crossing", point: near };
  const feet = guides.map(({ through: [x, y], along: [u, v] }): PlanPoint => {
    const k = (point[0] - x) * u + (point[1] - y) * v;
    return [x + u * k, y + v * k];
  });
  const foot = nearest(point, feet, tolerance);
  return foot === undefined ? undefined : { kind: "guide", point: foot };
}

/** Where guide `g` meets the line through `p` along unit `d`, `t` metres along it; none if parallel. */
function crossing(
  g: Guide,
  p: PlanPoint,
  d: PlanPoint,
): { readonly point: PlanPoint; readonly t: number } | undefined {
  const [u, v] = g.along;
  const denominator = u * d[1] - v * d[0];
  if (Math.abs(denominator) < 1e-9) return undefined;
  const [dx, dy] = [g.through[0] - p[0], g.through[1] - p[1]];
  const t = (dx * v - dy * u) / -denominator;
  return { point: [p[0] + d[0] * t, p[1] + d[1] * t], t };
}

function nearest(
  point: PlanPoint,
  candidates: readonly PlanPoint[],
  tolerance: number,
): PlanPoint | undefined {
  let best: { distance: number; at: PlanPoint } | undefined;
  for (const at of candidates) {
    const distance = Math.hypot(at[0] - point[0], at[1] - point[1]);
    if (distance <= tolerance && (best === undefined || distance < best.distance)) {
      best = { distance, at };
    }
  }
  return best?.at;
}

function directionOf([[x0, y0], [x1, y1]]: PlanSegment): PlanPoint {
  const length = Math.hypot(x1 - x0, y1 - y0);
  return [(x1 - x0) / length, (y1 - y0) / length];
}

function distanceToSegment(p: PlanPoint, [a, b]: PlanSegment): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length2 = dx * dx + dy * dy;
  const t =
    length2 === 0
      ? 0
      : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2));
  return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
}

/**
 * The other two corners of a rectangle on the side `a` → `b`, on the side `pointer` is, as
 * deep as the pointer is from that side or `depth` metres; undefined when the side or the
 * depth is shorter than 10 cm.
 */
export function rectangleFrom(
  a: PlanPoint,
  b: PlanPoint,
  pointer: PlanPoint,
  depth?: number,
): readonly [PlanPoint, PlanPoint] | undefined {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length < 0.1) return undefined;
  const across: PlanPoint = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
  const reach = (pointer[0] - b[0]) * across[0] + (pointer[1] - b[1]) * across[1];
  const k = depth === undefined ? reach : reach < 0 ? -depth : depth;
  if (!(Math.abs(k) >= 0.1)) return undefined;
  return [
    [b[0] + across[0] * k, b[1] + across[1] * k],
    [a[0] + across[0] * k, a[1] + across[1] * k],
  ];
}
