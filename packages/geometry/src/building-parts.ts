/**
 * CityGML 3.0 (OGC 20-010 §§6.4.5, 7.17): a Building contains BuildingParts.
 * A virtual division may close both solids. InteriorWallSurface describes a surface seen
 * from the inside of a construction, which cannot be inferred from contact between solids.
 */
import {
  BUILDING_CLASS,
  BUILDING_PART_CONTACT_PREFIX,
  type BuildingInput,
  buildBuilding,
  CLASS_OF,
  CLOSURE_CLASS,
  INTERIOR_WALL_CLASS,
} from "./building.ts";
import type { NewFeature, NewPolygon } from "./feature-tree.ts";
import type { Vec2 } from "./footprint.ts";
import { newellNormal, openRing, type Vec3 } from "./planarity.ts";
import { analyseShell } from "./shell.ts";
import { standingGround } from "./standing-ground.ts";

import { triangulate } from "./triangulate.ts";

export const BUILDING_PART_CLASS = "bldg:BuildingPart";
export const BUILDING_PART_PROPERTY = "bldg:buildingPart";
export const BUILDING_BOUNDARY_PROPERTY = "core:boundary";
export const PART_SOLID_PROPERTY = "core:lod2Solid";
export const PART_SURFACE_PROPERTY = "core:lod2MultiSurface";

/** A new part uses the building tool's surfaces and shell at LoD2. */
export function buildBuildingPart(input: Omit<BuildingInput, "lod">) {
  const built = buildBuilding({ ...input, lod: 2 });
  return built.ok
    ? { ...built, feature: { ...built.feature, className: BUILDING_PART_CLASS } }
    : built;
}

interface Member {
  readonly feature: NewFeature;
  /** Display name of an existing part, when present in the model. */
  readonly name?: string;
  /** Existing faces with observations (for example an opening or an appearance). */
  readonly protectedFaces?: readonly string[];
  readonly protectedSolid?: boolean;
}

interface Face {
  readonly polygon: NewPolygon;
  readonly surface: NewFeature;
  readonly plane: Plane;
}

interface Plane {
  readonly project: (p: Vec3) => Vec2;
  readonly lift: (p: Vec2) => Vec3;
  readonly normal: Vec3;
  readonly fits: (p: Vec3) => boolean;
}

const DISTANCE = 0.00001; // metres; numerical coincidence, without snapping or moving the outline
const AREA = 0.000001; // square metres
type Piece = { readonly ring: readonly Vec2[]; readonly closure: boolean };
type PartsResult =
  | { readonly ok: true; readonly feature: NewFeature }
  | { readonly ok: false; readonly problem: string };

/**
 * Assemble closed LoD2 parts. Only the faces across contacts with a newly drawn part are
 * considered for virtual closure. The flag records the drawing author's intent.
 */
export function assembleBuilding(
  objectid: string,
  existing: readonly Member[],
  additions: readonly NewFeature[],
  virtual: boolean,
): PartsResult {
  const members: readonly Member[] = [...existing, ...additions.map((feature) => ({ feature }))];
  const refuse = (problem: string): PartsResult => ({ ok: false, problem });
  if (members.length < 2) return refuse("Draw at least two parts for this building.");
  const parts: Part[] = [];
  for (const { feature, name } of members) {
    const read = readMember(feature);
    if (!read.ok) return refuse(`${name ?? feature.objectid}: ${read.problem}`);
    parts.push(read.part);
  }
  const cuts = new Map<Face, Vec2[][]>();
  const joined = members.map(() => new Set<number>());
  for (const [i, a] of parts.entries()) {
    for (const [j, b] of parts.entries()) {
      if (j <= i || j < existing.length) continue;
      if (a.top - b.base <= DISTANCE || b.top - a.base <= DISTANCE) continue;
      if (footprintsOverlap(a.footprint, b.footprint)) {
        return refuse(
          "The parts overlap in plan. Draw adjoining volumes with separate footprints.",
        );
      }
      for (const left of a.faces) {
        for (const right of b.faces) {
          const contact = sharedFace(left, right);
          if (contact === undefined) continue;
          if (contact === "complex" && virtual) {
            return refuse(
              "A wall with openings or a concave outline needs a separate review before creating a virtual division.",
            );
          }
          joined[i]?.add(j);
          joined[j]?.add(i);
          if (!virtual || contact === "complex") continue;
          for (const [index, face] of [
            [i, left],
            [j, right],
          ] as const) {
            if (face.surface.className === CLOSURE_CLASS) continue;
            if (face.surface.className === INTERIOR_WALL_CLASS) {
              return refuse(
                "A wall at the contact is an interior wall, recorded as a physical division. Give it another class before declaring the contact virtual.",
              );
            }
            if (members[index]?.protectedFaces?.includes(face.surface.objectid)) {
              return refuse(
                "A wall at the contact has recorded detail. Review it before declaring a virtual division.",
              );
            }
            const ring = contact.map((p) => face.plane.project(left.plane.lift(p)));
            cuts.set(face, [...(cuts.get(face) ?? []), ccw(ring)]);
          }
        }
      }
    }
  }
  const connected = new Set<number>(existing.length > 0 ? existing.map((_, i) => i) : [0]);
  for (const i of connected) for (const j of joined[i] ?? []) connected.add(j);
  if (connected.size !== members.length) {
    return refuse(
      "Each new part must connect to the building along a wall, with a shared area above ground.",
    );
  }
  const children: NewFeature["children"][number][] = [];
  for (const [i, part] of parts.entries()) {
    const feature = applyCuts(part, cuts);
    const member = members[i];
    if (
      feature !== part.feature &&
      member !== undefined &&
      (member.protectedSolid === true ||
        member.protectedFaces?.some((id) => {
          const original = part.feature.children.find((c) => c.feature.objectid === id)?.feature;
          const updated = feature.children.find((c) => c.feature.objectid === id)?.feature;
          return JSON.stringify(original?.geometries) !== JSON.stringify(updated?.geometries);
        }))
    ) {
      return refuse(
        "The division also changes a surface or solid with recorded detail. Review it before continuing.",
      );
    }
    if (!closed(feature))
      return refuse("The contact could not be divided into closed part shells.");
    children.push({ property: BUILDING_PART_PROPERTY, feature });
  }
  return { ok: true, feature: { objectid, className: BUILDING_CLASS, geometries: [], children } };
}

/** The polygon east/up plane of a vertical face, relative to a local origin. */
function wallPlane(polygon: NewPolygon): Plane | undefined {
  const points = openRing(polygon.exterior);
  const a = points[0];
  if (a === undefined) return undefined;
  const b = points.find((p) => Math.hypot(p[0] - a[0], p[1] - a[1]) > DISTANCE);
  if (b === undefined) return undefined;
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [x, y] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const normal = newellNormal(points);
  const fits = (p: Vec3) => Math.abs(x * (p[1] - a[1]) - y * (p[0] - a[0])) <= DISTANCE;
  if (!points.every(fits)) return undefined;
  return {
    project: (p) => [(p[0] - a[0]) * x + (p[1] - a[1]) * y, p[2] - a[2]],
    lift: ([u, z]) => [a[0] + x * u, a[1] + y * u, a[2] + z],
    normal,
    fits,
  };
}

interface Part {
  readonly feature: NewFeature;
  readonly footprint: NewPolygon;
  readonly base: number;
  readonly top: number;
  readonly faces: readonly Face[];
}

/** Why a feature cannot be a part, and the surface that would fix it, if one would. */
export interface PartRefusal {
  readonly problem: string;
  /** A level base classified otherwise, which as a ground surface would let it stand. */
  readonly base?: string;
}

type ReadMember =
  | { readonly ok: true; readonly part: Part }
  | ({ readonly ok: false } & PartRefusal);

/**
 * Why a feature cannot be a part of an assembled building, in words a person can act on;
 * undefined when it can.
 */
export function partProblem(feature: NewFeature): PartRefusal | undefined {
  const read = readMember(feature);
  if (read.ok) return undefined;
  return { problem: read.problem, ...(read.base === undefined ? {} : { base: read.base }) };
}

/** The surfaces two parts can touch along: walls, interior walls and closures. */
const CONTACT_CLASSES = [CLASS_OF.wall, INTERIOR_WALL_CLASS, CLOSURE_CLASS];

function readMember(feature: NewFeature): ReadMember {
  const refuse = (problem: string): ReadMember => ({ ok: false, problem });
  if (feature.className !== BUILDING_PART_CLASS) return refuse("It is not a building part.");
  if (!closed(feature)) {
    return refuse("Its LoD 2 boundary surfaces do not form one closed, outward-facing shell.");
  }
  const surfaces = feature.children.filter((c) => c.property === BUILDING_BOUNDARY_PROPERTY);
  const standing = standingGround(
    surfaces.flatMap(({ feature: surface }) =>
      polygons(surface).map((polygon) => ({
        ...surface,
        surface: polygon,
        ring: polygon.exterior,
      })),
    ),
  );
  if (!standing.ok) {
    const { message, base } = standing.problem;
    return { ok: false, problem: message, ...(base === undefined ? {} : { base }) };
  }
  const footprint = standing.ground.surface;
  const base = Math.min(...footprint.exterior.map((p) => p[2]));
  // Contacts are found between vertical walls rising from one base height.
  if (footprint.exterior.some((p) => p[2] - base > DISTANCE)) {
    return refuse("Its ground surface is not level; parts join on a level footprint.");
  }
  const top = Math.max(
    ...surfaces.flatMap(({ feature }) =>
      polygons(feature).flatMap((p) => p.exterior.map((q) => q[2])),
    ),
  );
  const faces = surfaces.flatMap(({ feature: surface }) =>
    !CONTACT_CLASSES.includes(surface.className)
      ? []
      : polygons(surface).flatMap((polygon) => {
          const plane = wallPlane(polygon);
          return plane === undefined ? [] : [{ polygon, plane, surface }];
        }),
  );
  return { ok: true, part: { feature, footprint, base, top, faces } };
}

function closed(feature: NewFeature) {
  const boundaries = feature.children
    .filter((c) => c.property === BUILDING_BOUNDARY_PROPERTY)
    .flatMap((c) => polygons(c.feature));
  if (boundaries.length === 0) return false;
  const shell = analyseShell(boundaries);
  return (
    shell.holeEdges === 0 &&
    shell.nonManifoldEdges === 0 &&
    shell.components === 1 &&
    shell.flipped.length === 0 &&
    shell.volume > 0
  );
}

const polygons = (feature: NewFeature) =>
  feature.geometries
    .filter((g) => g.property === PART_SURFACE_PROPERTY)
    .flatMap((g) => g.geometry.polygons);

function cross(a: Vec2, b: Vec2, p: Vec2) {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}

function signedArea(ring: readonly Vec2[]) {
  const origin = ring[0] ?? [0, 0];
  return (
    ring.reduce((sum, p, i) => sum + cross(origin, p, ring[(i + 1) % ring.length] as Vec2), 0) / 2
  );
}

const ccw = (ring: readonly Vec2[]) => (signedArea(ring) < 0 ? [...ring].reverse() : [...ring]);
const hasArea = (ring: readonly Vec2[]) => Math.abs(signedArea(ring)) > AREA;

/** Cut a polygon at a line, keeping one of the half planes. */
function halfPlane(ring: readonly Vec2[], a: Vec2, b: Vec2, side: 1 | -1) {
  const distance = (p: Vec2) => (side * cross(a, b, p)) / Math.hypot(b[0] - a[0], b[1] - a[1]);
  const out: Vec2[] = [];
  for (const [i, p] of ring.entries()) {
    const q = ring[(i + 1) % ring.length] as Vec2;
    const from = distance(p);
    const to = distance(q);
    if (from >= -DISTANCE) out.push(p);
    if ((from > DISTANCE && to < -DISTANCE) || (from < -DISTANCE && to > DISTANCE)) {
      const t = from / (from - to);
      out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
    }
  }
  return out;
}

function intersect(ring: readonly Vec2[], clip: readonly Vec2[]) {
  return clip.reduce<readonly Vec2[]>(
    (left, a, i) => halfPlane(left, a, clip[(i + 1) % clip.length] as Vec2, 1),
    ring,
  );
}

function triangles(polygon: NewPolygon, project: (p: Vec3) => Vec2) {
  const { indices, vertices } = triangulate(polygon);
  const flat = vertices.map(project);
  const result: Vec2[][] = [];
  for (let i = 0; i < indices.length; i += 3) {
    result.push(ccw(indices.slice(i, i + 3).map((j) => flat[j] as Vec2)));
  }
  return result;
}

function footprintsOverlap(a: NewPolygon, b: NewPolygon) {
  const plan = ([x, y]: Vec3): Vec2 => [x, y];
  const right = triangles(b, plan);
  return triangles(a, plan).some((t) => right.some((other) => hasArea(intersect(t, other))));
}

/** Positive-area contact of two opposite vertical faces, in the first face's plane. */
function sharedFace(a: Face, b: Face): readonly Vec2[] | "complex" | undefined {
  const {
    normal: [x, y, z],
    project,
    fits,
  } = a.plane;
  const [u, v, w] = b.plane.normal;
  if (x * u + y * v + z * w >= 0 || !b.polygon.exterior.every(fits)) return undefined;
  const left = ccw(openRing(a.polygon.exterior).map(project));
  const right = ccw(openRing(b.polygon.exterior).map(project));
  const convex = (ring: readonly Vec2[]) =>
    ring.every(
      (p, i) =>
        cross(p, ring[(i + 1) % ring.length] as Vec2, ring[(i + 2) % ring.length] as Vec2) >= -AREA,
    );
  if (
    !convex(left) ||
    !convex(right) ||
    (a.polygon.interiors?.length ?? 0) > 0 ||
    (b.polygon.interiors?.length ?? 0) > 0
  ) {
    const rightTriangles = triangles(b.polygon, project);
    return triangles(a.polygon, project).some((t) =>
      rightTriangles.some((q) => hasArea(intersect(t, q))),
    )
      ? "complex"
      : undefined;
  }
  const intersection = intersect(left, right);
  return hasArea(intersection) ? intersection : undefined;
}

/** Insert subdividing vertices on all polygons meeting a split edge, including the roof/ground. */
function nodeRings(polygons: readonly NewPolygon[]) {
  const vertices = polygons.flatMap((p) => [p.exterior, ...(p.interiors ?? [])].flatMap(openRing));
  const node = (ring: readonly Vec3[]) => {
    const open = openRing(ring);
    const noded = open.flatMap((a, i) => {
      const b = open[(i + 1) % open.length] as Vec3;
      const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const length = Math.hypot(x, y, z);
      const points = vertices
        .flatMap((p) => {
          const [u, v, w] = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
          const t = (u * x + v * y + w * z) / (length * length);
          if (
            t * length <= DISTANCE ||
            (1 - t) * length <= DISTANCE ||
            Math.hypot(u - t * x, v - t * y, w - t * z) > DISTANCE
          )
            return [];
          return [{ t, p }];
        })
        .sort((a, b) => a.t - b.t);
      return [
        a,
        ...points
          .filter((p, i) => (p.t - (points[i - 1]?.t ?? 0)) * length > DISTANCE)
          .map(({ p }) => p),
      ];
    });
    return [...noded, noded[0] as Vec3];
  };
  return new Map(
    polygons.map((p) => [
      p.objectid,
      {
        ...p,
        exterior: node(p.exterior),
        ...(p.interiors === undefined ? {} : { interiors: p.interiors.map(node) }),
      },
    ]),
  );
}

function applyCuts(part: Part, cuts: ReadonlyMap<Face, readonly Vec2[][]>): NewFeature {
  if (!part.faces.some((face) => cuts.has(face))) return part.feature;
  const byPolygon = new Map(part.faces.map((f) => [f.polygon.objectid, f]));
  const children = part.feature.children.flatMap((child) => {
    const old = child.feature;
    const closures: NewPolygon[] = [];
    const walls = polygons(old).flatMap((polygon) => {
      const face = byPolygon.get(polygon.objectid);
      const contacts = face === undefined ? undefined : cuts.get(face);
      if (contacts === undefined || face === undefined) return [polygon];
      const ring = openRing(polygon.exterior).map(face.plane.project);
      const forward = signedArea(ring) > 0;
      let pieces: Piece[] = [{ ring: ccw(ring), closure: false }];
      for (const contact of contacts) {
        pieces = pieces.flatMap((piece): Piece[] => {
          if (piece.closure || !hasArea(intersect(piece.ring, contact))) return [piece];
          let inside = piece.ring;
          const outside = contact.flatMap((a, i) => {
            const b = contact[(i + 1) % contact.length] as Vec2;
            const cut = halfPlane(inside, a, b, -1);
            inside = halfPlane(inside, a, b, 1);
            return hasArea(cut) ? [{ ring: cut, closure: false }] : [];
          });
          return [...outside, { ring: inside, closure: true }];
        });
      }
      return pieces.flatMap((piece, i) => {
        const exterior = (forward ? piece.ring : [...piece.ring].reverse()).map(face.plane.lift);
        const fragment = {
          objectid: `${polygon.objectid}-contact-${i + 1}`,
          exterior: [...exterior, exterior[0] as Vec3],
        };
        if (piece.closure) closures.push(fragment);
        return piece.closure ? [] : [fragment];
      });
    });
    if (closures.length === 0) return [child];
    const make = (objectid: string, className: string, ps: readonly NewPolygon[]) => ({
      property: child.property,
      feature: {
        ...old,
        objectid,
        className,
        geometries: [
          {
            property: PART_SURFACE_PROPERTY,
            lod: "2",
            geometry: {
              type: "MultiSurface" as const,
              objectid: `${objectid}-lod2-ms`,
              polygons: ps,
            },
          },
        ],
      },
    });
    return [
      ...(walls.length === 0 ? [] : [make(old.objectid, old.className, walls)]),
      make(`${BUILDING_PART_CONTACT_PREFIX}${old.objectid}`, CLOSURE_CLASS, closures),
    ];
  });
  const noded = nodeRings(children.flatMap((c) => polygons(c.feature)));
  const boundary = children.map((c) => ({
    ...c,
    feature: {
      ...c.feature,
      geometries: c.feature.geometries.map((g) => ({
        ...g,
        geometry: {
          ...g.geometry,
          polygons: g.geometry.polygons.map((p) => noded.get(p.objectid) ?? p),
        },
      })),
    },
  }));
  const id = part.feature.objectid;
  return {
    ...part.feature,
    geometries: [
      {
        property: PART_SOLID_PROPERTY,
        lod: "2",
        geometry: {
          type: "Solid",
          objectid: `${id}-lod2-solid`,
          shellObjectid: `${id}-lod2-shell`,
          polygons: [...noded.values()],
        },
      },
    ],
    children: boundary,
  };
}

export interface BuildingPartsSnapshot {
  readonly objectid: string;
  readonly version: number;
  readonly members: readonly Member[];
  /** A building without parts becomes the first part, keeping its boundary feature identities. */
  readonly main: boolean;
}

export type BuildingPartsSource =
  | {
      readonly ok: true;
      readonly snapshot: BuildingPartsSnapshot;
      readonly movesTerrainIntersectionCurve: boolean;
    }
  | ({ readonly ok: false; readonly properties?: readonly string[] } & PartRefusal);

/** The id of the first part when an existing shell becomes a part. */
export const mainPartId = (firstPart: string) => `${firstPart}-main`;

/** Prepare an extension from the observed version and the new shapes. */
export function extendBuilding(
  snapshot: BuildingPartsSnapshot,
  additions: readonly NewFeature[],
  virtual: boolean,
) {
  const first = additions[0];
  if (first === undefined) return { ok: false as const, problem: "Draw at least one new part." };
  const existing = snapshot.main
    ? snapshot.members.map((member) => ({
        ...member,
        feature: { ...member.feature, objectid: mainPartId(first.objectid) },
      }))
    : snapshot.members;
  return assembleBuilding(snapshot.objectid, existing, additions, virtual);
}

/** A side of a part's ground polygon in the database CRS. */
export interface BuildingPartSide {
  readonly id: string;
  readonly part: string;
  readonly ends: readonly [Vec3, Vec3];
}

/** Read candidate sides from the same ground boundaries used by the footprint snap. */
export function buildingPartSides(parts: readonly NewFeature[]): BuildingPartSide[] {
  const sides: BuildingPartSide[] = [];
  for (const part of parts) {
    for (const { feature: surface } of part.children) {
      if (surface.className !== CLASS_OF.ground) continue;
      for (const polygon of polygons(surface)) {
        const rings = [polygon.exterior, ...(polygon.interiors ?? [])].map(openRing);
        for (const [j, ring] of rings.entries()) {
          for (const [i, a] of ring.entries()) {
            const b = ring[(i + 1) % ring.length];
            if (b === undefined || Math.hypot(b[0] - a[0], b[1] - a[1]) <= DISTANCE) continue;
            sides.push({
              id: `${part.objectid}/${polygon.objectid}/${j}/${i}`,
              part: part.objectid,
              ends: [a, b],
            });
          }
        }
      }
    }
  }
  return sides;
}

/** The point at fraction `t` along the side, in the database CRS. */
export function pointOnBuildingPartSide({ ends: [a, b] }: BuildingPartSide, t: number): Vec3 {
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
}

function partSideFraction({ ends: [a, b] }: BuildingPartSide, point: Vec2): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const along = ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy);
  return Math.max(0, Math.min(1, along));
}

/** Whether a placed vertex can start this side, including at a corner shared by two sides. */
export function buildingPartSideContains(side: BuildingPartSide, point: Vec3): boolean {
  const at = pointOnBuildingPartSide(side, partSideFraction(side, [point[0], point[1]]));
  return Math.hypot(at[0] - point[0], at[1] - point[1], at[2] - point[2]) <= DISTANCE;
}

/** The side's base elevation if horizontal within the building shell's tolerance. */
export function buildingPartSideHeight({ ends: [a, b] }: BuildingPartSide): number | undefined {
  return Math.abs(a[2] - b[2]) <= DISTANCE ? Math.min(a[2], b[2]) : undefined;
}

/** Refine the viewport's snapped point on a part's footprint in the database CRS. */
export function snapBuildingPartCorner(
  point: Vec2,
  neighbours: readonly NewFeature[],
  tolerance = 0.02,
): Vec2 {
  // Repeat the last centimetres of the viewport's tangent-plane snap in the database CRS.
  let nearest = point;
  let distance = tolerance;
  for (const side of buildingPartSides(neighbours)) {
    const [x, y] = pointOnBuildingPartSide(side, partSideFraction(side, point));
    const gap = Math.hypot(x - point[0], y - point[1]);
    if (gap < distance) [nearest, distance] = [[x, y], gap];
  }
  return nearest;
}
