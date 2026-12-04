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

/** Proper crossing of two segments (touching at an end does not count). */
function segmentsCross(a: PlanPoint, b: PlanPoint, c: PlanPoint, d: PlanPoint): boolean {
  const side = (p: PlanPoint, q: PlanPoint, r: PlanPoint) =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}
