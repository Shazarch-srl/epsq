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
  BUILDING_PART_CONTACT_PREFIX,
  type BuildingProblem,
  buildShell,
  CLASS_OF,
  CLOSURE_CLASS,
  lod2Tree,
  type Roof,
  shellPolygon,
} from "./building.ts";
import type { NewFeature, NewPolygon } from "./feature-tree.ts";
import {
  type Footprint,
  type FootprintProblem,
  MIN_EDGE,
  toFootprint,
  type Vec2,
} from "./footprint.ts";
import {
  carryOpenings,
  type OpeningProblem,
  type RebuiltTree,
  type StandingOpening,
} from "./openings.ts";
import type { Vec3 } from "./planarity.ts";

/** A boundary surface of the feature as it is in the database. */
export interface ExistingSurface {
  readonly objectid: string;
  /** Qualified class name, e.g. `con:WallSurface`. */
  readonly className: string;
  /** Exterior rings of its polygons below LoD 3, in the database CRS. */
  readonly rings: readonly (readonly Vec3[])[];
  /** It also has an LoD 3 geometry or openings (ADR-0024). */
  readonly lod3?: true;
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
  /** The parts tool wrote a paired virtual contact. */
  readonly sharedBoundary?: true;
  /** Corners dropped because they were closer than 1 cm to the one before (`joinCloseCorners`). */
  readonly joined: number;
  /** It has an LoD 3 shell, which a rebuild redoes or ends (ADR-0024). */
  readonly lod3?: true;
  /** Its openings as they stand, when they were read; the rebuild carries them. */
  readonly openings?: readonly StandingOpening[];
}

export interface ReadOptions {
  /**
   * Join consecutive footprint corners closer than 1 cm, keeping the first: data often has
   * them, and a footprint refuses them. Each joined corner moves by less than 1 cm and the
   * sliver of wall between them ends; the person chooses it, as it changes the geometry of
   * surfaces that keep their objectid.
   */
  readonly joinCloseCorners?: boolean;
}

/** Whether the tools could read the part had its close corners been joined. */
export const joinable = (problems: readonly PartProblem[]) =>
  problems.length > 0 && problems.every((p) => p.code === "short-edge");

/** The ring without corners closer than MIN_EDGE to the one kept before them, and how many went. */
function joinCorners(ring: readonly Vec2[]): { points: Vec2[]; joined: number } {
  const open = [...ring];
  const [first] = open;
  const last = open.at(-1);
  if (first !== undefined && last !== undefined && first[0] === last[0] && first[1] === last[1]) {
    open.pop();
  }
  const kept: Vec2[] = [];
  for (const p of open) {
    const before = kept.at(-1);
    if (before === undefined || Math.hypot(p[0] - before[0], p[1] - before[1]) >= MIN_EDGE) {
      kept.push(p);
    }
  }
  // The ring closes on itself: the last corner kept may sit on the first.
  const [start] = kept;
  const end = kept.at(-1);
  if (start !== undefined && end !== undefined && kept.length > 1) {
    if (Math.hypot(end[0] - start[0], end[1] - start[1]) < MIN_EDGE) kept.pop();
  }
  return { points: kept, joined: open.length - kept.length };
}

export type PartProblem = GroundProblem | FootprintProblem;

/** Why a feature has no single ground polygon for the part tools to stand on. */
export type GroundProblem = { readonly code: "ground"; readonly message: string };

/**
 * The single polygon of a feature's ground surfaces, which every part tool stands on, or why
 * there is none; `grounds` are those polygons, in any form.
 */
export function standingGround<T>(
  grounds: readonly T[],
):
  | { readonly ok: true; readonly ground: T }
  | { readonly ok: false; readonly problem: GroundProblem } {
  const [ground, ...more] = grounds;
  if (ground === undefined) {
    const message =
      "None of its LoD 2 boundary surfaces is classified as a ground surface, so it has no footprint to stand on.";
    return { ok: false, problem: { code: "ground", message } };
  }
  if (more.length > 0) {
    const message = `Its ground surface has ${grounds.length} polygons; the tools need a footprint of one.`;
    return { ok: false, problem: { code: "ground", message } };
  }
  return { ok: true, ground };
}

const GROUND = CLASS_OF.ground;
const ROOF = CLASS_OF.roof;
/** How far apart (m) a wall's corner and a footprint corner may be and still meet. */
const SAME_POINT = 0.01;

/**
 * The footprint, heights and edge surfaces of a feature, or why its roof cannot be corrected;
 * `openings` are the ones it has as they stand, for the tools that rebuild it.
 */
export function readPart(
  surfaces: readonly ExistingSurface[],
  options: ReadOptions = {},
  openings?: readonly StandingOpening[],
):
  | { readonly ok: true; readonly part: PartShape }
  | { readonly ok: false; readonly problems: PartProblem[] } {
  const standing = standingGround(
    surfaces
      .filter((s) => s.className === GROUND)
      .flatMap((surface) => surface.rings.map((ring) => ({ surface, ring }))),
  );
  if (!standing.ok) return { ok: false, problems: [standing.problem] };
  const { surface: ground, ring } = standing.ground;
  const plan = ring.map((p): Vec2 => [p[0], p[1]]);
  const corners =
    options.joinCloseCorners === true ? joinCorners(plan) : { points: plan, joined: 0 };
  const drawn = toFootprint(corners.points);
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
      ...(surfaces.some(
        (s) => s.className === CLOSURE_CLASS && s.objectid.startsWith(BUILDING_PART_CONTACT_PREFIX),
      )
        ? { sharedBoundary: true as const }
        : {}),
      joined: corners.joined,
      ...(surfaces.some((s) => s.lod3 === true) ? { lod3: true as const } : {}),
      ...(openings === undefined ? {} : { openings }),
    },
  };
}

/**
 * The rebuilt trees with the parts' openings carried into them (ADR-0024); refused when a part
 * has an LoD 3 shell whose openings were not read, as they would be lost.
 */
export function withOpenings(
  trees: readonly RebuiltTree[],
  parts: readonly PartShape[],
  newId: () => string,
):
  | { readonly ok: true; readonly features: NewFeature[] }
  | { readonly ok: false; readonly problems: OpeningProblem[] } {
  if (parts.some((p) => p.lod3 === true && p.openings === undefined)) {
    const message = "Its openings were not read, and the new shape would lose them.";
    return { ok: false, problems: [{ code: "lod3", message }] };
  }
  return carryOpenings(
    trees,
    parts.flatMap((p) => p.openings ?? []),
    newId,
  );
}

/** The part tools cannot update the shared division from only one shell. */
export const sharedBoundaryProblem: BuildingProblem = {
  code: "shared-boundary",
  message:
    "This part shares a virtual division. Edit the contact on both parts to change the shape.",
};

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
  | { readonly ok: false; readonly problems: (BuildingProblem | OpeningProblem)[] } {
  const { part, newId } = input;
  if (part.sharedBoundary) return { ok: false, problems: [sharedBoundaryProblem] };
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
  const carried = withOpenings([{ feature, lod3: part.lod3 === true }], [part], newId);
  // One tree in, one out.
  return carried.ok ? { ok: true, feature: carried.features[0] ?? feature } : carried;
}
