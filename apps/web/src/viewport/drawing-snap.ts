import { snap } from "@epsq/geometry";
import { Plane, type Ray, Vector3 } from "three";
import type { PartSideHit } from "./part-side-overlay.ts";
import { facadeNear, type PlanPoint, type PlanSegment, squareTo } from "./sketch.ts";

/** Search this far in plan for the facade that guides the first edge. */
export const FACADE_REACH = 5;

/** What a drawn vertex snapped to on the drawing plane. */
export type Snap = "corner" | "edge" | "close" | "square";
export type DrawPoint = {
  readonly point: Vector3;
  readonly snap: Snap | undefined;
  readonly guide?: Vector3 | undefined;
  readonly parts?: readonly PartSideHit[];
};

/** What drawing snaps to, around local or plan points. */
export interface SnapTargets {
  /** Corners of the shown buildings and drafts: a drawn corner stands at their foot. */
  cornersNear(point: Vector3, radius: number): Vector3[];
  /** Those corners and vector layers' vertices: all of them snap. */
  snapCornersNear(point: Vector3, radius: number): Vector3[];
  /** Facades of the shown buildings and drafts, and vector layers' edges. */
  facadesNear(at: PlanPoint, radius: number): PlanSegment[];
}

/** Corners of one shape closer than this (m) in plan are the same corner. */
const SAME_CORNER = 0.02;

/** What to snap to, but for an outline's own corners and edges: moved a little, it would stick. */
export function targetsPast(
  targets: SnapTargets,
  own: readonly PlanPoint[],
  plan: (point: Vector3) => PlanPoint,
): SnapTargets {
  const isOwn = ([x, y]: PlanPoint) =>
    own.some((p) => Math.hypot(p[0] - x, p[1] - y) < SAME_CORNER);
  return {
    cornersNear: targets.cornersNear,
    snapCornersNear: (point, radius) =>
      targets.snapCornersNear(point, radius).filter((corner) => !isOwn(plan(corner))),
    facadesNear: (at, radius) =>
      targets.facadesNear(at, radius).filter(([a, b]) => !(isOwn(a) && isOwn(b))),
  };
}

/** Intersect the drawing plane, estimating a local level only before it has been fixed. */
export function drawingPlaneHit(
  ray: Ray,
  reference: { readonly up: Vector3; readonly level: Vector3 },
  estimate?: {
    readonly nearby: (point: Vector3, radius: number) => Vector3[];
    readonly radius: number;
  },
): Vector3 | null {
  const plane = new Plane().setFromNormalAndCoplanarPoint(reference.up, reference.level);
  const hit = ray.intersectPlane(plane, new Vector3());
  if (hit === null || estimate === undefined) return hit;
  const { nearby, radius } = estimate;
  let foot = Number.POSITIVE_INFINITY;
  const projected = new Vector3();
  for (const point of nearby(hit, radius)) {
    if (plane.projectPoint(point, projected).distanceTo(hit) < radius) {
      foot = Math.min(foot, plane.distanceToPoint(point));
    }
  }
  if (!Number.isFinite(foot)) return hit;
  plane.constant -= foot;
  return ray.intersectPlane(plane, hit);
}

interface DrawTargets {
  readonly corners: (point: Vector3, radius: number) => Vector3[];
  readonly facades: (point: PlanPoint, radius: number) => PlanSegment[];
  readonly guide: () => { at: Vector3; draped: boolean; crossing: boolean } | undefined;
  readonly plan: (point: Vector3) => PlanPoint;
  readonly place: (point: PlanPoint, level: Vector3) => Vector3;
}

/** Resolve the proposed vertex, keeping the visible guide hit as feedback when it wins. */
export function snapDrawPoint(
  hit: Vector3,
  input: {
    readonly sketch: readonly Vector3[];
    readonly square: boolean;
    readonly tolerance: number;
  },
  { corners, facades, guide, plan, place }: DrawTargets,
): DrawPoint {
  const { sketch, square, tolerance } = input;
  const last = sketch.at(-1);
  if (square && last !== undefined) {
    const before = sketch.at(-2);
    const from = plan(last);
    // The street front stands in for the preceding edge when drawing the first side.
    const along =
      before === undefined
        ? facadeNear(from, facades(from, FACADE_REACH), FACADE_REACH)
        : undefined;
    const behind =
      before !== undefined
        ? plan(before)
        : along === undefined
          ? undefined
          : ([from[0] - along[0], from[1] - along[1]] as const);
    return { point: place(squareTo(from, behind, plan(hit)), last), snap: "square" };
  }
  const first = sketch[0];
  if (sketch.length >= 3 && first !== undefined && first.distanceTo(hit) < tolerance) {
    return { point: first.clone(), snap: "close" };
  }
  const onGuide = guide();
  if (onGuide?.draped) {
    return {
      point: place(plan(onGuide.at), hit),
      snap: onGuide.crossing ? "corner" : "edge",
      guide: onGuide.at,
    };
  }
  let best: Vector3 | undefined;
  let bestDistance = tolerance;
  for (const v of corners(hit, tolerance)) {
    const candidate = place(plan(v), hit);
    const distance = candidate.distanceTo(hit);
    if (distance < bestDistance) [best, bestDistance] = [candidate, distance];
  }
  if (best !== undefined) return { point: best, snap: "corner" };
  if (onGuide !== undefined) {
    return { point: place(plan(onGuide.at), hit), snap: onGuide.crossing ? "corner" : "edge" };
  }
  const at = plan(hit);
  const onFacade = snap(at, facades(at, tolerance), tolerance);
  return onFacade.kind === "none"
    ? { point: hit, snap: undefined }
    : { point: place(onFacade.point, hit), snap: onFacade.kind === "vertex" ? "corner" : "edge" };
}
