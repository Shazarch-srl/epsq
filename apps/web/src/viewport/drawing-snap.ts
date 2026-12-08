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
