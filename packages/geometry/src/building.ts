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
  | { readonly type: "shed" | "gable" | "hip"; readonly ridgeHeight: number };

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
  | { readonly code: "lod1-flat"; readonly message: string }
  | { readonly code: "courtyard-flat"; readonly message: string };

type SurfaceKind = "ground" | "wall" | "roof";

/** A boundary polygon of the shell, outward-facing, as open rings. */
export interface ShellSurface {
  readonly kind: SurfaceKind;
  readonly ring: readonly Vec3[];
  /** Courtyards cut out of a ground or roof surface, oriented against `ring`. */
  readonly holes?: readonly (readonly Vec3[])[];
}

/** The class this tool makes, for the editor to name what is being created. */
export const BUILDING_CLASS = "bldg:Building";

const CLASS_OF: Readonly<Record<SurfaceKind, string>> = {
  ground: "con:GroundSurface",
  wall: "con:WallSurface",
  roof: "con:RoofSurface",
};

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
    if (roof.type !== "shed" && !isRectangle(footprint.points)) {
      problems.push({
        code: "needs-rectangle",
        message: `A ${roof.type} roof needs a rectangular footprint.`,
      });
    }
  }
  if (problems.length > 0) return { ok: false, problems };

  const points = footprint.points;
  const at = (p: Vec2, h: number): Vec3 => [p[0], p[1], z + h];
  const ground: ShellSurface = { kind: "ground", ring: [...points].reverse().map((p) => at(p, 0)) };

  if (roof.type === "flat" || roof.type === "shed") {
    const height = roof.type === "flat" ? () => eaves : shedHeight(points, eaves, roof.ridgeHeight);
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

  // A rectangle with p0–p1 along the long side; the ridge runs the same way.
  const [p0, p1, p2, p3] = longSideFirst(points);
  const ridge = roof.ridgeHeight;
  const mid = (a: Vec2, b: Vec2): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const [e0, e1, e2, e3] = [p0, p1, p2, p3].map((p) => at(p, eaves)) as [Vec3, Vec3, Vec3, Vec3];
  const [b0, b1, b2, b3] = [p0, p1, p2, p3].map((p) => at(p, 0)) as [Vec3, Vec3, Vec3, Vec3];

  if (roof.type === "gable") {
    const r0 = at(mid(p3, p0), ridge);
    const r1 = at(mid(p1, p2), ridge);
    return {
      ok: true,
      surfaces: [
        ground,
        wall([b0, b1, e1, e0]),
        wall([b1, b2, e2, r1, e1]),
        wall([b2, b3, e3, e2]),
        wall([b3, b0, e0, r0, e3]),
        { kind: "roof", ring: [e0, e1, r1, r0] },
        { kind: "roof", ring: [e2, e3, r0, r1] },
      ],
    };
  }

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
 * Shed roof over any footprint: lowest along the longest edge, rising to `ridge` at the
 * corner farthest from it. Every point lies on one plane, so the roof is planar.
 */
function shedHeight(points: readonly Vec2[], eaves: number, ridge: number) {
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
  const depth = (p: Vec2) => (p[0] - a[0]) * inward[0] + (p[1] - a[1]) * inward[1];
  const deepest = Math.max(...points.map(depth));
  return (p: Vec2) => eaves + ((ridge - eaves) * depth(p)) / deepest;
}

function longSideFirst(points: readonly Vec2[]): [Vec2, Vec2, Vec2, Vec2] {
  const [a, b, c, d] = points as [Vec2, Vec2, Vec2, Vec2];
  const first = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const second = Math.hypot(c[0] - b[0], c[1] - b[1]);
  return first >= second ? [a, b, c, d] : [b, c, d, a];
}

/** Objectids derive from the building's, so a unique building id keeps them all unique. */
function toTree(objectid: string, lod: 1 | 2, surfaces: readonly ShellSurface[]): NewFeature {
  const close = (ring: readonly Vec3[]) => [...ring, ring[0] as Vec3];
  const rings = (s: ShellSurface) => ({
    exterior: close(s.ring),
    ...(s.holes === undefined ? {} : { interiors: s.holes.map(close) }),
  });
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
            polygons: surfaces.map((s, i) => ({
              objectid: `${objectid}-lod1-poly-${i + 1}`,
              ...rings(s),
            })),
          },
        },
      ],
      children: [],
    };
  }
  const counts = new Map<SurfaceKind, number>();
  const named = surfaces.map((s) => {
    const n = (counts.get(s.kind) ?? 0) + 1;
    counts.set(s.kind, n);
    const id = `${objectid}-${s.kind}-${n}`;
    const polygon: NewPolygon = { objectid: `${id}-poly`, ...rings(s) };
    return { id, kind: s.kind, polygon };
  });
  return {
    objectid,
    className: BUILDING_CLASS,
    geometries: [
      {
        property: "core:lod2Solid",
        lod: "2",
        geometry: {
          type: "Solid",
          objectid: `${objectid}-lod2-solid`,
          shellObjectid: `${objectid}-lod2-shell`,
          polygons: named.map((s) => s.polygon),
        },
      },
    ],
    children: named.map((s) => ({
      property: "core:boundary",
      feature: {
        objectid: s.id,
        className: CLASS_OF[s.kind],
        geometries: [
          {
            property: "core:lod2MultiSurface",
            lod: "2",
            geometry: { type: "MultiSurface", objectid: `${s.id}-lod2-ms`, polygons: [s.polygon] },
          },
        ],
        children: [],
      },
    })),
  };
}
