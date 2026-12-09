/**
 * The ground every part tool stands on: one level `GroundSurface` polygon (OGC 20-010,
 * Construction). When there is none, the shape says why, not only the classes: whether one
 * level polygon facing down could take the ground class, or whether nothing it has could, as
 * under a bridge deck stored as a building.
 */
import { CLASS_OF } from "./building.ts";
import { facingOf, type Vec3 } from "./planarity.ts";

/** One polygon of a boundary surface; `surface` is whatever the caller wants back. */
export interface BoundaryPolygon<T> {
  readonly surface: T;
  readonly objectid: string;
  readonly className: string;
  readonly ring: readonly Vec3[];
}

/**
 * What a class change can do for a feature without ground: give the ground class to its level
 * base, named by objectid, or nothing, as under a sloping underside.
 */
export type GroundRemedy =
  | { readonly kind: "classify-base"; readonly base: string }
  | { readonly kind: "none" };

/** Why a feature has no single ground polygon for the part tools to stand on. */
export interface GroundProblem {
  readonly code: "ground";
  readonly message: string;
  /** Given when the shape decides it; absent when its geometry needs checking instead. */
  readonly remedy?: GroundRemedy;
}

/** How far (m) the corners of a level polygon may stray from one height. */
const LEVEL = 0.01;

/**
 * The single ground polygon among a feature's boundary polygons, or why there is none, in
 * words that say whether a class change would give one.
 */
export function standingGround<T>(
  polygons: readonly BoundaryPolygon<T>[],
):
  | { readonly ok: true; readonly ground: BoundaryPolygon<T> }
  | { readonly ok: false; readonly problem: GroundProblem } {
  const grounds = polygons.filter((p) => p.className === CLASS_OF.ground);
  const [ground, ...more] = grounds;
  if (ground !== undefined && more.length === 0) return { ok: true, ground };
  if (ground !== undefined) {
    const message = `It stands on ${grounds.length} ground polygons; the tools need a footprint of one.`;
    return { ok: false, problem: { code: "ground", message } };
  }
  return { ok: false, problem: withoutGround(polygons) };
}

/** Why nothing is a ground surface, and which polygon could be one, if any. */
function withoutGround(polygons: readonly BoundaryPolygon<unknown>[]): GroundProblem {
  const problem = (message: string, remedy?: GroundRemedy): GroundProblem => ({
    code: "ground",
    message,
    ...(remedy === undefined ? {} : { remedy }),
  });
  const down = polygons.filter((p) => facingOf(p.ring) === "down");
  if (down.length === 0) {
    return problem(
      "None of its LoD 2 boundary surfaces faces down, so it has no base to stand on.",
    );
  }
  const lowest = Math.min(...polygons.flatMap((p) => heights(p.ring)));
  const bases = down.filter((p) => Math.min(...heights(p.ring)) - lowest <= LEVEL);
  // The underside of an overhang is higher than the base; one sloping from the base down to
  // the lowest point, as a bridge deck's does, makes the base a sliver of an inclined underside.
  if (bases.some((p) => !level(p.ring))) return sloping(down);
  const [base] = bases;
  if (base !== undefined && bases.length === 1) {
    return problem(
      `Its base, a level polygon facing down at ${metres(lowest)} m, is a ${base.className}, not a ${CLASS_OF.ground}.`,
      { kind: "classify-base", base: base.objectid },
    );
  }
  if (bases.length > 1) {
    return problem(
      `Its base is ${bases.length} level polygons facing down at ${metres(lowest)} m, and none is a ground surface; the tools need a footprint of one.`,
    );
  }
  // Polygons face down but none lies level at the lowest point: the lowest corner is a wall's.
  return sloping(down);
}

/** Why an underside that is not one level polygon at the lowest point cannot be ground. */
function sloping(down: readonly BoundaryPolygon<unknown>[]): GroundProblem {
  const all = down.flatMap((p) => heights(p.ring));
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const where =
    high - low <= LEVEL ? `at ${metres(low)} m` : `between ${metres(low)} and ${metres(high)} m`;
  const slopes = down.some((p) => !level(p.ring)) ? ", sloping," : "";
  const underside = `${down.length} polygon${down.length === 1 ? "" : "s"} facing down${slopes}`;
  return {
    code: "ground",
    message: `It does not stand on level ground: its underside is ${underside} ${where}, and none is a ground surface. The tools need one level ground polygon, which no class change would give it.`,
    remedy: { kind: "none" },
  };
}

const heights = (ring: readonly Vec3[]) => ring.map((p) => p[2]);
const level = (ring: readonly Vec3[]) =>
  Math.max(...heights(ring)) - Math.min(...heights(ring)) <= LEVEL;
const metres = (n: number) => n.toFixed(2);
