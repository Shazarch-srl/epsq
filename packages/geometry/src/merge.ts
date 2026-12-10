/**
 * Merge building parts, or buildings, whose footprints touch (R3 step 5, ADR-0018): the person
 * picks which one continues; the others end. On the continuing one the roof tool's rule B
 * applies (ADR-0017): its ground and the surfaces standing on its own footprint edges keep
 * their objectid and class; surfaces on the others' edges are new, of the class they had; the
 * closures where they met go, and the roof is rebuilt.
 *
 * CityGML 3.0 (OGC 20-010): §8.2.1.19 ClosureSurface; building.xsd for BuildingPart.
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
import type { OpeningProblem } from "./openings.ts";
import {
  type ExistingSurface,
  endingLowerLod,
  type PartShape,
  sharedBoundaryProblem,
  withOpenings,
} from "./roof-correction.ts";

/** How close (m) two corners, or a corner and an edge, must be to meet. */
const MEET = 0.01;

export type MergeProblem = { readonly code: "merge"; readonly message: string } | FootprintProblem;

/**
 * The footprint covering all of `footprints`, which must touch along edges, one after the
 * other, without overlapping or enclosing a gap. Corners where they met stay, so every edge of
 * the result lies on an edge of one of them.
 */
export function mergeFootprints(
  footprints: readonly Footprint[],
):
  | { readonly ok: true; readonly footprint: Footprint }
  | { readonly ok: false; readonly problems: MergeProblem[] } {
  const [first, ...rest] = footprints;
  if (first === undefined || rest.length === 0) return refuse("Choose at least two to merge.");
  let merged = first;
  for (const next of rest) {
    const result = mergeTwo(merged, next);
    if (!result.ok) return result;
    merged = result.footprint;
  }
  return { ok: true, footprint: merged };
}

const refuse = (message: string) => ({
  ok: false as const,
  problems: [{ code: "merge" as const, message }],
});

function mergeTwo(
  a: Footprint,
  b: Footprint,
):
  | { readonly ok: true; readonly footprint: Footprint }
  | { readonly ok: false; readonly problems: MergeProblem[] } {
  if ((a.holes ?? []).length > 0 || (b.holes ?? []).length > 0) {
    return refuse("Footprints with courtyards are not merged.");
  }
  // One index per place: corners closer than MEET are the same corner.
  const places: Vec2[] = [];
  const place = (p: Vec2) => {
    const found = places.findIndex((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= MEET);
    if (found >= 0) return found;
    places.push(p);
    return places.length - 1;
  };
  // Each ring's edges, cut where a corner of the other ring lies on them.
  const edges = (ring: readonly Vec2[], other: readonly Vec2[]) =>
    ring.flatMap((p, i) => {
      const q = ring[(i + 1) % ring.length] as Vec2;
      const between = other
        .map((c) => ({ c, t: along(c, p, q) }))
        .filter(({ c, t }) => t !== undefined && onSegment(c, p, q))
        .sort((x, y) => (x.t ?? 0) - (y.t ?? 0))
        .map(({ c }) => c);
      const stops = [p, ...between, q].map(place);
      return stops.slice(1).flatMap((to, k) => {
        const from = stops[k] as number;
        return from === to ? [] : [[from, to] as const];
      });
    });
  const all = [...edges(a.points, b.points), ...edges(b.points, a.points)];
  const key = (from: number, to: number) => `${from} ${to}`;
  const present = new Set(all.map(([from, to]) => key(from, to)));
  // An edge both rings walk, in opposite directions, is where they meet: it goes.
  const outline = all.filter(([from, to]) => !present.has(key(to, from)));
  if (outline.length === all.length) return refuse("They do not share a stretch of wall.");
  const next = new Map<number, number>();
  for (const [from, to] of outline) {
    if (next.has(from)) return refuse("They meet in more than one place, or only at a corner.");
    next.set(from, to);
  }
  const ring: Vec2[] = [];
  const start = outline[0]?.[0] as number;
  for (let at: number | undefined = start; ring.length <= outline.length; at = next.get(at)) {
    if (at === undefined) return refuse("Their outlines do not close into one.");
    ring.push(places[at] as Vec2);
    if (next.get(at) === start) break;
  }
  if (ring.length !== outline.length) {
    return refuse("They meet in more than one place, enclosing a gap.");
  }
  const result = toFootprint(ring);
  if (!result.ok) return result;
  // Corners moved up to MEET to meet change the area by at most that much along the outlines.
  const slack = MEET * (perimeter(a.points) + perimeter(b.points));
  if (Math.abs(result.footprint.area - (a.area + b.area)) > slack) {
    return refuse("They overlap: merge only footprints that touch.");
  }
  return result;
}

const perimeter = (ring: readonly Vec2[]) =>
  ring.reduce((sum, p, i) => {
    const q = ring[(i + 1) % ring.length] as Vec2;
    return sum + Math.hypot(q[0] - p[0], q[1] - p[1]);
  }, 0);

/** Position of `c` along p→q as a fraction, when strictly between them. */
function along(c: Vec2, p: Vec2, q: Vec2): number | undefined {
  const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
  const len2 = dx * dx + dy * dy;
  const t = ((c[0] - p[0]) * dx + (c[1] - p[1]) * dy) / len2;
  const margin = MEET / Math.sqrt(len2);
  return t > margin && t < 1 - margin ? t : undefined;
}

/** Whether `p` lies on the segment from `a` to `b`, within MEET. */
function onSegment(p: Vec2, a: Vec2, b: Vec2): boolean {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = Math.hypot(dx, dy);
  if (len === 0) return false;
  const off = Math.abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / len;
  const t = (dx * (p[0] - a[0]) + dy * (p[1] - a[1])) / (len * len);
  return off <= MEET && t >= -MEET / len && t <= 1 + MEET / len;
}

export interface PartMerge {
  /** The feature that continues, with what the tool read of it. */
  readonly objectid: string;
  readonly className: string;
  readonly part: PartShape;
  /** What the tool read of the features that end in it. */
  readonly merged: readonly PartShape[];
  /** Height of the eaves above the continuing part's base (m); the whole height when flat. */
  readonly eavesHeight: number;
  readonly roof: Roof;
  /** A fresh id for each new surface and geometry. */
  readonly newId: () => string;
}

/** The continuing feature's new tree over the merged footprint, or why it cannot be made. */
export function mergeParts(
  input: PartMerge,
):
  | { readonly ok: true; readonly feature: NewFeature }
  | { readonly ok: false; readonly problems: (MergeProblem | BuildingProblem | OpeningProblem)[] } {
  const { part, merged, newId } = input;
  if (part.sharedBoundary || merged.some((p) => p.sharedBoundary)) {
    return { ok: false, problems: [sharedBoundaryProblem] };
  }
  const union = mergeFootprints([part.footprint, ...merged.map((m) => m.footprint)]);
  if (!union.ok) return union;
  const shell = buildShell({
    footprint: union.footprint,
    baseHeight: part.baseHeight,
    eavesHeight: input.eavesHeight,
    lod: 2,
    roof: input.roof,
  });
  if (!shell.ok) return shell;
  // The surface standing on the edge of a part's footprint that a stretch lies on.
  const standing = (shape: PartShape, p: Vec2, q: Vec2): ExistingSurface | null | undefined => {
    const points = shape.footprint.points;
    const i = points.findIndex((a, k) => {
      const b = points[(k + 1) % points.length] as Vec2;
      return onSegment(p, a, b) && onSegment(q, a, b);
    });
    // null: on this part's edge, with nothing standing on it.
    return i < 0 ? undefined : (shape.onEdge[i] ?? null);
  };
  const surfaces = new Map<string, { className: string; polygons: NewPolygon[] }>();
  const add = (objectid: string, className: string, polygon: NewPolygon) => {
    const entry = surfaces.get(objectid) ?? { className, polygons: [] };
    entry.polygons.push(polygon);
    surfaces.set(objectid, entry);
  };
  for (const s of shell.surfaces) {
    const polygon = shellPolygon(s, newId());
    if (s.kind === "ground") add(part.ground.objectid, part.ground.className, polygon);
    else if (s.kind === "roof") add(newId(), CLASS_OF.roof, polygon);
    else {
      const [p, q] = [s.ring[0], s.ring[1]];
      const base: [Vec2, Vec2] | undefined =
        p === undefined || q === undefined
          ? undefined
          : [
              [p[0], p[1]],
              [q[0], q[1]],
            ];
      const own = base === undefined ? undefined : standing(part, ...base);
      const theirs =
        base === undefined
          ? undefined
          : merged.map((m) => standing(m, ...base)).find((x) => x !== undefined);
      if (own) add(own.objectid, own.className, polygon);
      else add(newId(), theirs?.className ?? CLASS_OF.wall, polygon);
    }
  }
  const feature = lod2Tree(
    { objectid: input.objectid, className: input.className },
    { objectid: newId(), shellObjectid: newId() },
    [...surfaces].map(([objectid, s]) => ({
      objectid,
      className: s.className,
      multiSurfaceObjectid: newId(),
      polygons: s.polygons,
    })),
  );
  // The merged ones end with their LoD 3 shells; their openings come along in the new walls.
  const carried = withOpenings([{ feature, lod3: part.lod3 === true }], [part, ...merged], newId);
  // The merged ones end whole; only the continuing one's lower LoD needs ending.
  return carried.ok
    ? { ok: true, feature: endingLowerLod(carried.features[0] ?? feature, part) }
    : carried;
}
