/**
 * The building tool (ADR-0006, ADR-0012): a footprint, heights and a roof type become a
 * Building with a closed solid and classified boundary surfaces, ready for `create-feature`.
 * Geometry tools are where CityGML class and property names are allowed (AGENTS.md).
 *
 * CityGML 3.0 (OGC 20-010): Building module for `bldg:Building`; Construction module for
 * `con:GroundSurface`, `con:WallSurface`, `con:RoofSurface`; Core module for `core:boundary`
 * and the LoD geometry properties `core:lod1Solid`, `core:lod2Solid`, `core:lod2MultiSurface`.
 */
import type { NewFeature, NewPolygon } from "./feature-tree.ts";
import { type Footprint, isRectangle, MIN_EDGE, type Vec2 } from "./footprint.ts";
import type { Vec3 } from "./planarity.ts";

/** Roof shapes (AdV roof types 1000 flat, 2100 shed, 3100 gable, 3200 hip). */
export type Roof =
  | { readonly type: "flat" }
  | { readonly type: "hip"; readonly ridgeHeight: number }
  | {
      readonly type: "gable";
      readonly ridgeHeight: number;
      /** Turn the roof axis across the footprint instead of along it. */
      readonly ridgeAcross?: boolean;
    }
  | {
      readonly type: "shed";
      readonly ridgeHeight: number;
      /** Slope parallel to the longest wall instead of away from it. */
      readonly ridgeAcross?: boolean;
      /** Slope the other way. With `ridgeAcross`, the four ways a shed roof can face. */
      readonly slopeReversed?: boolean;
    };

export interface BuildingInput {
  readonly objectid: string;
  readonly footprint: Footprint;
  /** Terrain height under the footprint, in the CRS's vertical reference (m). */
  readonly baseHeight: number;
  /** Height of the eaves above the base (m); the whole height for a flat roof. */
  readonly eavesHeight: number;
  readonly lod: 1 | 2;
  /** LoD1 buildings are blocks: their roof is flat. */
  readonly roof: Roof;
}

export type BuildingProblem =
  | { readonly code: "height"; readonly message: string }
  | { readonly code: "ridge-below-eaves"; readonly message: string }
  | { readonly code: "needs-rectangle"; readonly message: string }
  | { readonly code: "ridge-crossing"; readonly message: string }
  | { readonly code: "lod1-flat"; readonly message: string }
  | { readonly code: "courtyard-flat"; readonly message: string }
  | { readonly code: "shared-boundary"; readonly message: string };

export type SurfaceKind = "ground" | "wall" | "roof";

/** A boundary polygon of the shell, outward-facing, as open rings. */
export interface ShellSurface {
  readonly kind: SurfaceKind;
  readonly ring: readonly Vec3[];
  /** Courtyards cut out of a ground or roof surface, oriented against `ring`. */
  readonly holes?: readonly (readonly Vec3[])[];
}

/** The class this tool makes, for the editor to name what is being created. */
export const BUILDING_CLASS = "bldg:Building";

/** Virtual boundary between modeled spaces (OGC 20-010 §8.2.1.19). */
export const CLOSURE_CLASS = "core:ClosureSurface";

/** Object IDs for virtual contacts with a counterpart owned by another part. */
export const BUILDING_PART_CONTACT_PREFIX = "epsq-part-contact-";

export const CLASS_OF: Readonly<Record<SurfaceKind, string>> = {
  ground: "con:GroundSurface",
  wall: "con:WallSurface",
  roof: "con:RoofSurface",
};

/**
 * Mostly level outer surfaces that are neither ground nor roof (OGC 20-010, Construction):
 * facing down, such as the underside of an overhang or a deck; facing up, such as a terrace.
 */
export const OUTER_CEILING_CLASS = "con:OuterCeilingSurface";
export const OUTER_FLOOR_CLASS = "con:OuterFloorSurface";

/**
 * A wall seen from inside a construction (OGC 20-010, Construction), such as one shared with
 * an adjoining building; only a person's evidence makes a wall one, never contact alone.
 */
export const INTERIOR_WALL_CLASS = "con:InteriorWallSurface";

/** Build the Building tree, or say why the inputs cannot make one. */
export function buildBuilding(
  input: BuildingInput,
):
  | { readonly ok: true; readonly feature: NewFeature }
  | { readonly ok: false; readonly problems: BuildingProblem[] } {
  const shell = buildShell(input);
  if (!shell.ok) return shell;
  return { ok: true, feature: toTree(input.objectid, input.lod, shell.surfaces) };
}

/** The outward-facing polygons of the closed shell, each with its kind. */
export function buildShell(
  input: Omit<BuildingInput, "objectid">,
):
  | { readonly ok: true; readonly surfaces: ShellSurface[] }
  | { readonly ok: false; readonly problems: BuildingProblem[] } {
  const { footprint, baseHeight: z, eavesHeight: eaves, roof } = input;
  const problems: BuildingProblem[] = [];
  if (!(eaves > 0)) {
    problems.push({ code: "height", message: "The building needs a height above 0 m." });
  }
  const holes = footprint.holes ?? [];
  if (roof.type !== "flat" && holes.length > 0) {
    problems.push({
      code: "courtyard-flat",
      message: "A building with a courtyard gets a flat roof here.",
    });
  }
  if (roof.type !== "flat") {
    if (input.lod === 1) {
      problems.push({ code: "lod1-flat", message: "LoD 1 buildings have flat roofs." });
    }
    if (!(roof.ridgeHeight > eaves)) {
      problems.push({
        code: "ridge-below-eaves",
        message: "The ridge must be higher than the eaves.",
      });
    }
    if (roof.type === "hip" && !isRectangle(footprint.points)) {
      problems.push({
        code: "needs-rectangle",
        message: "A hip roof needs a rectangular footprint.",
      });
    }
  }
  if (problems.length > 0) return { ok: false, problems };

  const points = footprint.points;
  const at = (p: Vec2, h: number): Vec3 => [p[0], p[1], z + h];
  const ground: ShellSurface = { kind: "ground", ring: [...points].reverse().map((p) => at(p, 0)) };

  if (roof.type === "flat" || roof.type === "shed") {
    const height = roof.type === "flat" ? () => eaves : shedHeight(points, eaves, roof);
    // A wall per edge; courtyards run clockwise, so their walls face into the courtyard.
    const walls = (ring: readonly Vec2[]) =>
      ring.map((a, i) => {
        const b = ring[(i + 1) % ring.length] as Vec2;
        return wall([at(a, 0), at(b, 0), at(b, height(b)), at(a, height(a))]);
      });
    const cut = (rings: readonly Vec3[][]) => (rings.length > 0 ? { holes: rings } : {});
    return {
      ok: true,
      surfaces: [
        { ...ground, ...cut(holes.map((h) => [...h].reverse().map((p) => at(p, 0)))) },
        ...walls(points),
        ...holes.flatMap(walls),
        {
          kind: "roof",
          ring: points.map((p) => at(p, height(p))),
          ...cut(holes.map((h) => h.map((p) => at(p, height(p))))),
        },
      ],
    };
  }

  if (roof.type === "gable") {
    const surfaces = gable(points, at, eaves, roof.ridgeHeight, roof.ridgeAcross === true);
    if (surfaces === undefined) {
      const message = "The ridge would cross this outline more than twice: no gable roof here.";
      return { ok: false, problems: [{ code: "ridge-crossing", message }] };
    }
    return { ok: true, surfaces: [ground, ...surfaces] };
  }

  // Hip, over a rectangle with p0–p1 along the long side; the ridge runs the same way.
  const [p0, p1, p2, p3] = longSideFirst(points);
  const ridge = roof.ridgeHeight;
  const mid = (a: Vec2, b: Vec2): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const [e0, e1, e2, e3] = [p0, p1, p2, p3].map((p) => at(p, eaves)) as [Vec3, Vec3, Vec3, Vec3];
  const [b0, b1, b2, b3] = [p0, p1, p2, p3].map((p) => at(p, 0)) as [Vec3, Vec3, Vec3, Vec3];

  // Hip: equal slopes all round, so the ridge stops half the width from each end.
  const length = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  const width = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
  const inset = width / 2 / length;
  const along = (a: Vec2, b: Vec2, t: number): Vec2 => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
  ];
  const walls = [
    wall([b0, b1, e1, e0]),
    wall([b1, b2, e2, e1]),
    wall([b2, b3, e3, e2]),
    wall([b3, b0, e0, e3]),
  ];
  if (length - width < MIN_EDGE) {
    // Square: the ridge shrinks to the apex of a pyramid.
    const apex = at(mid(p0, p2), ridge);
    const faces = [e0, e1, e2, e3].map(
      (e, i): ShellSurface => ({
        kind: "roof",
        ring: [e, [e1, e2, e3, e0][i] as Vec3, apex],
      }),
    );
    return { ok: true, surfaces: [ground, ...walls, ...faces] };
  }
  const r0 = at(along(mid(p3, p0), mid(p1, p2), inset), ridge);
  const r1 = at(along(mid(p1, p2), mid(p3, p0), inset), ridge);
  return {
    ok: true,
    surfaces: [
      ground,
      ...walls,
      { kind: "roof", ring: [e0, e1, r1, r0] },
      { kind: "roof", ring: [e1, e2, r1] },
      { kind: "roof", ring: [e2, e3, r0, r1] },
      { kind: "roof", ring: [e3, e0, r0] },
    ],
  };
}

const wall = (ring: Vec3[]): ShellSurface => ({ kind: "wall", ring });

/**
 * The walls and two roof faces of a gable roof over any footprint: the ridge runs along the
 * long side of the footprint's smallest enclosing rectangle (across it when `across`), through
 * its middle, and each side slopes down to `eaves` at its farthest corner. Undefined when the ridge line meets the
 * outline other than at two points, which would split a side into several faces.
 */
function gable(
  points: readonly Vec2[],
  at: (p: Vec2, h: number) => Vec3,
  eaves: number,
  ridge: number,
  turned: boolean,
): ShellSurface[] | undefined {
  const { across, middle, half } = ridgeAxis(points, turned);
  const o = points[0] as Vec2;
  const off = (p: Vec2) => (p[0] - o[0]) * across[0] + (p[1] - o[1]) * across[1] - middle;
  const onRidge = (p: Vec2) => Math.abs(off(p)) <= RIDGE_TOLERANCE;
  // Corners on the ridge get its height exactly, so walls and roof faces share their points.
  const top = (p: Vec2) =>
    at(p, onRidge(p) ? ridge : eaves + ((ridge - eaves) * (half - Math.abs(off(p)))) / half);
  const crossings = points.map((a, i): Vec2 | undefined => {
    const b = points[(i + 1) % points.length] as Vec2;
    const [da, db] = [off(a), off(b)];
    if (onRidge(a) || onRidge(b) || da * db > 0) return undefined;
    const t = da / (da - db);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  });
  // The outline with the ridge's crossings in it; the two points on the ridge split it.
  const ring = points.flatMap((p, i) => {
    const x = crossings[i];
    return x === undefined ? [p] : [p, x];
  });
  const split = ring.flatMap((p, i) => (onRidge(p) ? [i] : []));
  if (split.length !== 2) return undefined;
  const [i, j] = split as [number, number];
  const sides = [ring.slice(i, j + 1), [...ring.slice(j), ...ring.slice(0, i + 1)]];
  if (sides.some((side) => side.length < 3)) return undefined;
  const walls = points.map((a, k) => {
    const b = points[(k + 1) % points.length] as Vec2;
    const x = crossings[k];
    return wall([at(a, 0), at(b, 0), top(b), ...(x === undefined ? [] : [top(x)]), top(a)]);
  });
  return [...walls, ...sides.map((side): ShellSurface => ({ kind: "roof", ring: side.map(top) }))];
}

/** How near the ridge line (m) a corner counts as on it. */
const RIDGE_TOLERANCE = 1e-6;

/**
 * The ridge line of a gable: along the long side of the smallest rectangle around the
 * footprint that has a side along one of its edges (along the short side when `turned`),
 * halfway across it. `middle` and `half`
 * are measured along `across` from the first corner.
 */
function ridgeAxis(
  points: readonly Vec2[],
  turned: boolean,
): {
  readonly across: Vec2;
  readonly middle: number;
  readonly half: number;
} {
  const o = points[0] as Vec2;
  const extent = (u: Vec2) => {
    const s = points.map((p) => (p[0] - o[0]) * u[0] + (p[1] - o[1]) * u[1]);
    return { min: Math.min(...s), max: Math.max(...s) };
  };
  const candidates = points.map((a, i) => {
    const b = points[(i + 1) % points.length] as Vec2;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u: Vec2 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const v: Vec2 = [-u[1], u[0]];
    const [eu, ev] = [extent(u), extent(v)];
    const [lu, lv] = [eu.max - eu.min, ev.max - ev.min];
    return { area: lu * lv, across: lu >= lv !== turned ? v : u };
  });
  const { across } = candidates.reduce((best, c) => (c.area < best.area - 1e-9 ? c : best));
  const { min, max } = extent(across);
  return { across, middle: (min + max) / 2, half: (max - min) / 2 };
}

/**
 * Shed roof over any footprint: one plane rising away from the longest edge, from `eaves`
 * at the lowest corner to the ridge height at the highest. Turned, it rises parallel to that
 * edge; reversed, the other way.
 */
function shedHeight(points: readonly Vec2[], eaves: number, roof: Extract<Roof, { type: "shed" }>) {
  let low = 0;
  let longest = 0;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length] as Vec2;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length > longest) [low, longest] = [i, length];
  });
  const a = points[low] as Vec2;
  const b = points[(low + 1) % points.length] as Vec2;
  // Inward normal of a counter-clockwise ring's edge: to its left.
  const inward: Vec2 = [-(b[1] - a[1]) / longest, (b[0] - a[0]) / longest];
  const rising: Vec2 = roof.ridgeAcross === true ? [-inward[1], inward[0]] : inward;
  const direction: Vec2 = roof.slopeReversed === true ? [-rising[0], -rising[1]] : rising;
  const projection = (p: Vec2) => (p[0] - a[0]) * direction[0] + (p[1] - a[1]) * direction[1];
  // From the lowest corner, not the longest edge: a concave outline can reach behind it.
  const minimum = Math.min(...points.map(projection));
  const depth = (p: Vec2) => projection(p) - minimum;
  const deepest = Math.max(...points.map(depth));
  return (p: Vec2) => eaves + ((roof.ridgeHeight - eaves) * depth(p)) / deepest;
}

function longSideFirst(points: readonly Vec2[]): [Vec2, Vec2, Vec2, Vec2] {
  const [a, b, c, d] = points as [Vec2, Vec2, Vec2, Vec2];
  const first = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const second = Math.hypot(c[0] - b[0], c[1] - b[1]);
  return first >= second ? [a, b, c, d] : [b, c, d, a];
}

/** A shell surface as a polygon with closed rings. */
export function shellPolygon(surface: ShellSurface, objectid: string): NewPolygon {
  const close = (ring: readonly Vec3[]) => [...ring, ring[0] as Vec3];
  return {
    objectid,
    exterior: close(surface.ring),
    ...(surface.holes === undefined ? {} : { interiors: surface.holes.map(close) }),
  };
}

/** A boundary surface of an LoD 2 tree, with its geometry ids. */
export interface Lod2Surface {
  readonly objectid: string;
  readonly className: string;
  readonly multiSurfaceObjectid: string;
  readonly polygons: readonly NewPolygon[];
}

/**
 * An LoD 2 feature: its boundary surfaces under `core:boundary`, each with a
 * `core:lod2MultiSurface`, and a `core:lod2Solid` that reuses their polygons.
 */
export function lod2Tree(
  feature: { readonly objectid: string; readonly className: string },
  solid: { readonly objectid: string; readonly shellObjectid: string },
  surfaces: readonly Lod2Surface[],
): NewFeature {
  return {
    ...feature,
    geometries: [
      {
        property: "core:lod2Solid",
        lod: "2",
        geometry: { type: "Solid", ...solid, polygons: surfaces.flatMap((s) => s.polygons) },
      },
    ],
    children: surfaces.map((s) => ({
      property: "core:boundary",
      feature: {
        objectid: s.objectid,
        className: s.className,
        geometries: [
          {
            property: "core:lod2MultiSurface",
            lod: "2",
            geometry: {
              type: "MultiSurface",
              objectid: s.multiSurfaceObjectid,
              polygons: s.polygons,
            },
          },
        ],
        children: [],
      },
    })),
  };
}

/** Objectids derive from the building's, so a unique building id keeps them all unique. */
function toTree(objectid: string, lod: 1 | 2, surfaces: readonly ShellSurface[]): NewFeature {
  if (lod === 1) {
    return {
      objectid,
      className: BUILDING_CLASS,
      geometries: [
        {
          property: "core:lod1Solid",
          lod: "1",
          geometry: {
            type: "Solid",
            objectid: `${objectid}-lod1-solid`,
            shellObjectid: `${objectid}-lod1-shell`,
            polygons: surfaces.map((s, i) => shellPolygon(s, `${objectid}-lod1-poly-${i + 1}`)),
          },
        },
      ],
      children: [],
    };
  }
  const counts = new Map<SurfaceKind, number>();
  const named = surfaces.map((s): Lod2Surface => {
    const n = (counts.get(s.kind) ?? 0) + 1;
    counts.set(s.kind, n);
    const id = `${objectid}-${s.kind}-${n}`;
    return {
      objectid: id,
      className: CLASS_OF[s.kind],
      multiSurfaceObjectid: `${id}-lod2-ms`,
      polygons: [shellPolygon(s, `${id}-poly`)],
    };
  });
  return lod2Tree(
    { objectid, className: BUILDING_CLASS },
    { objectid: `${objectid}-lod2-solid`, shellObjectid: `${objectid}-lod2-shell` },
    named,
  );
}
