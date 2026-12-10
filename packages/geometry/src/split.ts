/**
 * Split a building part in two along a cut (R3 step 5, ADR-0018). The person picks which
 * piece continues the part; the other is a new part of the same building. On each piece the
 * roof tool's rule B applies (ADR-0017): on the continuing piece the ground and the surfaces
 * standing on a kept stretch of footprint edge keep their objectid and class; the new piece's
 * surfaces are all new, each of the class of the surface it was cut from. Where the pieces
 * meet, each gets a closure surface; roofs are rebuilt.
 *
 * CityGML 3.0 (OGC 20-010): a BuildingPart "would be considered a Building, if it were not
 * part of a collection of other BuildingParts" (building.xsd); §8.2.1.19 ClosureSurface.
 */
import {
  type BuildingProblem,
  buildShell,
  CLASS_OF,
  CLOSURE_CLASS,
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

export { CLOSURE_CLASS } from "./building.ts";

/**
 * Properties a split leaves with the continuing piece only (ADR-0018, option ii): an outside
 * system's reference names the object that continues, not the piece cut off it.
 */
export const KEPT_BY_CONTINUING = ["core:externalReference"] as const;

/** How close (m) a corner must be to the cut, or to an edge, to lie on it. */
const ON_LINE = 0.01;

export type CutProblem = { readonly code: "cut"; readonly message: string } | FootprintProblem;

/** The two footprints a cut makes: left and right of it, seen from its first point. */
export interface CutFootprint {
  readonly left: Footprint;
  readonly right: Footprint;
}

/**
 * Cut a footprint along the segment from `cut[0]` to `cut[1]`, which must cross its outline
 * exactly twice, starting and ending outside it. Corners on the cut are shared by both pieces.
 */
export function cutFootprint(
  footprint: Footprint,
  cut: readonly [Vec2, Vec2],
):
  | { readonly ok: true; readonly pieces: CutFootprint }
  | { readonly ok: false; readonly problems: CutProblem[] } {
  const refuse = (message: string) => ({
    ok: false as const,
    problems: [{ code: "cut" as const, message }],
  });
  if ((footprint.holes ?? []).length > 0) return refuse("A footprint with courtyards is not cut.");
  const [a, b] = cut;
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length < ON_LINE) return refuse("Draw the cut across the outline.");
  const d: Vec2 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  // Signed distance from the cut's line (left positive) and position along it (m).
  const across = (p: Vec2) => d[0] * (p[1] - a[1]) - d[1] * (p[0] - a[0]);
  const along = (p: Vec2) => d[0] * (p[0] - a[0]) + d[1] * (p[1] - a[1]);
  const onCut = (p: Vec2) =>
    Math.abs(across(p)) <= ON_LINE && along(p) >= -ON_LINE && along(p) <= length + ON_LINE;

  // The outline with the points where the cut crosses an edge put in.
  const ring: { readonly p: Vec2; readonly on: boolean }[] = [];
  const points = footprint.points;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length] as Vec2;
    ring.push({ p, on: onCut(p) });
    const [sp, sq] = [across(p), across(q)];
    if (Math.abs(sp) > ON_LINE && Math.abs(sq) > ON_LINE && sp * sq < 0) {
      const t = sp / (sp - sq);
      const x: Vec2 = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
      if (onCut(x)) ring.push({ p: x, on: true });
    }
  });
  const n = ring.length;
  const at = (k: number) => ring[((k % n) + n) % n] as (typeof ring)[number];
  if (ring.some((r, k) => r.on && at(k + 1).on)) return refuse("The cut runs along an edge.");
  // A corner on the cut whose neighbours are on one side only touches it: not a crossing.
  const crossings = ring.flatMap((r, k) =>
    r.on && Math.sign(across(at(k - 1).p)) !== Math.sign(across(at(k + 1).p)) ? [k] : [],
  );
  const [c0, c1] = crossings;
  // A corner that only touches the cut would leave a piece hanging on one point.
  const touching = ring.filter((r) => r.on).length;
  if (crossings.length !== 2 || touching !== 2 || c0 === undefined || c1 === undefined) {
    return refuse("The cut must cross the outline exactly twice.");
  }
  if (inside(footprint, a) || inside(footprint, b)) {
    return refuse("Start and end the cut outside the outline.");
  }
  const walk = (from: number, to: number) => {
    const out: Vec2[] = [];
    for (let k = from; ; k++) {
      out.push(at(k).p);
      if (((k % n) + n) % n === to) return out;
    }
  };
  const first = toFootprint(walk(c0, c1));
  const second = toFootprint(walk(c1, c0));
  if (!first.ok || !second.ok) {
    return {
      ok: false,
      problems: [...(first.ok ? [] : first.problems), ...(second.ok ? [] : second.problems)],
    };
  }
  const leftFirst = walk(c0, c1).some((p) => across(p) > ON_LINE);
  return {
    ok: true,
    pieces: leftFirst
      ? { left: first.footprint, right: second.footprint }
      : { left: second.footprint, right: first.footprint },
  };
}

/** Whether a point lies inside a footprint (ray casting). */
function inside(footprint: Footprint, p: Vec2): boolean {
  let inside = false;
  const pts = footprint.points;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length] as Vec2;
    if (a[1] > p[1] !== b[1] > p[1]) {
      const x = a[0] + ((p[1] - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
      if (x > p[0]) inside = !inside;
    }
  });
  return inside;
}

/** The roof of one piece: its eaves above the base (m; the whole height when flat). */
export interface PieceRoof {
  readonly eavesHeight: number;
  readonly roof: Roof;
}

export interface PartSplit {
  readonly objectid: string;
  readonly className: string;
  readonly part: PartShape;
  readonly cut: readonly [Vec2, Vec2];
  /** Which side keeps the objectid (ADR-0018): the larger by default, as the tool proposes. */
  readonly continuing: "left" | "right";
  readonly roofs: { readonly left: PieceRoof; readonly right: PieceRoof };
  /** The objectid of the piece that does not continue. */
  readonly newObjectid: string;
  /** A fresh id for each new surface and geometry: ids are new in every version. */
  readonly newId: () => string;
}

/** The continuing piece's new tree and the new piece's tree, or why the split cannot be made. */
export function splitPart(
  input: PartSplit,
):
  | { readonly ok: true; readonly continuing: NewFeature; readonly created: NewFeature }
  | { readonly ok: false; readonly problems: (CutProblem | BuildingProblem | OpeningProblem)[] } {
  if (input.part.sharedBoundary) return { ok: false, problems: [sharedBoundaryProblem] };
  const cut = cutFootprint(input.part.footprint, input.cut);
  if (!cut.ok) return cut;
  const other = input.continuing === "left" ? "right" : "left";
  const continuing = piece(
    input,
    cut.pieces[input.continuing],
    input.roofs[input.continuing],
    true,
  );
  const created = piece(input, cut.pieces[other], input.roofs[other], false);
  if (!continuing.ok || !created.ok) {
    return {
      ok: false,
      problems: [
        ...(continuing.ok ? [] : continuing.problems),
        ...(created.ok ? [] : created.problems),
      ],
    };
  }
  // The part's openings go with the piece their wall stands on.
  const carried = withOpenings(
    [
      { feature: continuing.feature, lod3: input.part.lod3 === true },
      { feature: created.feature, lod3: false },
    ],
    [input.part],
    input.newId,
  );
  if (!carried.ok) return carried;
  const [kept = continuing.feature, cutOff = created.feature] = carried.features;
  return { ok: true, continuing: endingLowerLod(kept, input.part), created: cutOff };
}

/** One piece's tree: on the continuing piece, kept surfaces carry their objectid. */
function piece(
  input: PartSplit,
  footprint: Footprint,
  roof: PieceRoof,
  continues: boolean,
):
  | { readonly ok: true; readonly feature: NewFeature }
  | { readonly ok: false; readonly problems: BuildingProblem[] } {
  const { part, newId } = input;
  const shell = buildShell({
    footprint,
    baseHeight: part.baseHeight,
    eavesHeight: roof.eavesHeight,
    lod: 2,
    roof: roof.roof,
  });
  if (!shell.ok) return shell;
  const original = part.footprint.points;
  // The edge of the old footprint a stretch lies on, or undefined for the cut.
  const sourceEdge = (p: Vec2, q: Vec2) =>
    original.findIndex((a, i) => {
      const b = original[(i + 1) % original.length] as Vec2;
      return onSegment(p, a, b) && onSegment(q, a, b);
    });
  const surfaces = new Map<string, { className: string; polygons: NewPolygon[] }>();
  const add = (objectid: string, className: string, polygon: NewPolygon) => {
    const entry = surfaces.get(objectid) ?? { className, polygons: [] };
    entry.polygons.push(polygon);
    surfaces.set(objectid, entry);
  };
  for (const s of shell.surfaces) {
    const polygon = shellPolygon(s, newId());
    if (s.kind === "ground") {
      if (continues) add(part.ground.objectid, part.ground.className, polygon);
      else add(newId(), CLASS_OF.ground, polygon);
      continue;
    }
    if (s.kind === "roof") {
      add(newId(), CLASS_OF.roof, polygon);
      continue;
    }
    // Walls start with their two base corners, on the footprint edge they stand on.
    const [p, q] = [s.ring[0], s.ring[1]];
    const edge = p === undefined || q === undefined ? -1 : sourceEdge([p[0], p[1]], [q[0], q[1]]);
    const from: ExistingSurface | undefined = edge < 0 ? undefined : part.onEdge[edge];
    if (edge < 0) add(newId(), CLOSURE_CLASS, polygon);
    else if (continues && from !== undefined) add(from.objectid, from.className, polygon);
    else add(newId(), from?.className ?? CLASS_OF.wall, polygon);
  }
  return {
    ok: true,
    feature: lod2Tree(
      { objectid: continues ? input.objectid : input.newObjectid, className: input.className },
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

/** Whether `p` lies on the segment from `a` to `b`, within ON_LINE. */
function onSegment(p: Vec2, a: Vec2, b: Vec2): boolean {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = Math.hypot(dx, dy);
  if (len === 0) return false;
  const off = Math.abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / len;
  const t = (dx * (p[0] - a[0]) + dy * (p[1] - a[1])) / (len * len);
  return off <= ON_LINE && t >= -ON_LINE / len && t <= 1 + ON_LINE / len;
}
