/**
 * Correct the roof of an existing building part or building (R3, ADR-0017). The footprint is
 * kept, and so is the identity of what stands on it (rule B): the ground surface and every
 * wall or closure surface on a footprint edge keep their objectid and class. The roof is a
 * new roof: its faces, and surfaces that do not stand on the footprint (walls between roof
 * levels), are left out of the tree and so terminated at commit.
 *
 * CityGML 3.0 (OGC 20-010): §8.2.1.11 boundary surfaces, §8.15.1.17 RoofSurface,
 * §8.2.1.19 ClosureSurface.
 */
import {
  type BuildingProblem,
  buildShell,
  CLASS_OF,
  lod2Tree,
  type Roof,
  shellPolygon,
} from "./building.ts";
import type { NewFeature, NewPolygon } from "./feature-tree.ts";
import { type Footprint, type FootprintProblem, toFootprint, type Vec2 } from "./footprint.ts";
import type { Vec3 } from "./planarity.ts";

/** A boundary surface of the feature as it is in the database. */
export interface ExistingSurface {
  readonly objectid: string;
  /** Qualified class name, e.g. `con:WallSurface`. */
  readonly className: string;
  /** Exterior rings of its polygons, in the database CRS. */
  readonly rings: readonly (readonly Vec3[])[];
}

/** What the roof tool reads from a feature's surfaces before correcting its roof. */
export interface PartShape {
  readonly footprint: Footprint;
  /** Height of the ground surface (m), the lowest when it is not level. */
  readonly baseHeight: number;
  /** The current roof: lowest and highest roof point above the base (m). */
  readonly eavesHeight: number;
  readonly ridgeHeight: number;
  /** Per footprint edge (from corner i to i + 1), the surface standing on it, if any. */
  readonly onEdge: readonly (ExistingSurface | undefined)[];
  readonly ground: ExistingSurface;
}

export type PartProblem = { readonly code: "ground"; readonly message: string } | FootprintProblem;

const GROUND = CLASS_OF.ground;
const ROOF = CLASS_OF.roof;
/** How far apart (m) a wall's corner and a footprint corner may be and still meet. */
const SAME_POINT = 0.01;

/** The footprint, heights and edge surfaces of a feature, or why its roof cannot be corrected. */
export function readPart(
  surfaces: readonly ExistingSurface[],
):
  | { readonly ok: true; readonly part: PartShape }
  | { readonly ok: false; readonly problems: PartProblem[] } {
  const grounds = surfaces.filter((s) => s.className === GROUND);
  const ground = grounds[0];
  const ring = ground?.rings[0];
  if (grounds.length !== 1 || ground?.rings.length !== 1 || ring === undefined) {
    const message = "Correcting a roof needs one ground surface made of one polygon.";
    return { ok: false, problems: [{ code: "ground", message }] };
  }
  const drawn = toFootprint(ring.map((p): Vec2 => [p[0], p[1]]));
  if (!drawn.ok) return drawn;
  const { footprint } = drawn;
  const baseHeight = Math.min(...ring.map((p) => p[2]));
  const roofPoints = surfaces.filter((s) => s.className === ROOF).flatMap((s) => s.rings.flat());
  const tops = (roofPoints.length > 0 ? roofPoints : surfaces.flatMap((s) => s.rings.flat())).map(
    (p) => p[2] - baseHeight,
  );
  const points = footprint.points;
  const onEdge = points.map((a, i) => {
    const b = points[(i + 1) % points.length] as Vec2;
    return surfaces.find((s) => s !== ground && s.rings.some((r) => standsOn(r, a, b, baseHeight)));
  });
  return {
    ok: true,
    part: {
      footprint,
      baseHeight,
      eavesHeight: Math.min(...tops),
      ridgeHeight: Math.max(...tops),
      onEdge,
      ground,
    },
  };
}

/** Whether a ring has a corner at the base on `a` and another on `b`. */
function standsOn(ring: readonly Vec3[], a: Vec2, b: Vec2, base: number): boolean {
  const near = (q: Vec2) =>
    ring.findIndex(
      (p) =>
        Math.hypot(p[0] - q[0], p[1] - q[1]) <= SAME_POINT && Math.abs(p[2] - base) <= SAME_POINT,
    );
  const [i, j] = [near(a), near(b)];
  return i >= 0 && j >= 0 && i !== j;
}

export interface RoofCorrection {
  readonly objectid: string;
  readonly className: string;
  readonly part: PartShape;
  /** Height of the new eaves above the base (m); the whole height for a flat roof. */
  readonly eavesHeight: number;
  readonly roof: Roof;
  /** A fresh id for each new surface and geometry: ids are new in every version. */
  readonly newId: () => string;
}

/**
 * The feature's new tree with the corrected roof. Kept surfaces carry their objectid; the
 * old roof's surfaces and those off the footprint are not in it (ADR-0017).
 */
export function correctRoof(
  input: RoofCorrection,
):
  | { readonly ok: true; readonly feature: NewFeature }
  | { readonly ok: false; readonly problems: BuildingProblem[] } {
  const { part, newId } = input;
  const shell = buildShell({
    footprint: part.footprint,
    baseHeight: part.baseHeight,
    eavesHeight: input.eavesHeight,
    lod: 2,
    roof: input.roof,
  });
  if (!shell.ok) return shell;
  const points = part.footprint.points;
  // Walls start with their two base corners, on the footprint edge they stand on.
  const edgeOf = (ring: readonly Vec3[]) =>
    points.findIndex((a, i) => {
      const b = points[(i + 1) % points.length] as Vec2;
      const [p, q] = [ring[0], ring[1]];
      return p?.[0] === a[0] && p[1] === a[1] && q?.[0] === b[0] && q[1] === b[1];
    });
  const surfaces = new Map<string, { className: string; polygons: NewPolygon[] }>();
  const add = (objectid: string, className: string, polygon: NewPolygon) => {
    const entry = surfaces.get(objectid) ?? { className, polygons: [] };
    entry.polygons.push(polygon);
    surfaces.set(objectid, entry);
  };
  for (const s of shell.surfaces) {
    const polygon = shellPolygon(s, newId());
    const kept =
      s.kind === "ground"
        ? part.ground
        : s.kind === "wall"
          ? part.onEdge[edgeOf(s.ring)]
          : undefined;
    if (kept === undefined) add(newId(), CLASS_OF[s.kind], polygon);
    else add(kept.objectid, kept.className, polygon);
  }
  return {
    ok: true,
    feature: lod2Tree(
      { objectid: input.objectid, className: input.className },
      { objectid: newId(), shellObjectid: newId() },
      [...surfaces].map(([objectid, s]) => ({
        objectid,
        className: s.className,
        multiSurfaceObjectid: newId(),
        polygons: s.polygons,
      })),
    ),
  };
}
