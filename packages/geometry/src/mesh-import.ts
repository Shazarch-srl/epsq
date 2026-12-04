/**
 * A building from an imported triangle mesh, such as a photogrammetry model prepared in
 * Blender (ADR-0008, docs/architecture/blender-interop.md). Triangles are always planar, so
 * each becomes one polygon (ADR-0006); they are classified by their normal into the thematic
 * surfaces of the CityGML 3.0 Construction module (OGC 20-010, Construction: GroundSurface,
 * WallSurface, RoofSurface, OuterCeilingSurface). A closed, consistently oriented mesh also
 * becomes the building's solid; an open one (photogrammetry rarely has a bottom) does not.
 */
import type { NewFeature, NewPolygon } from "./feature-tree.ts";
import type { Triangle } from "./glb.ts";
import type { Vec3 } from "./planarity.ts";

export type MeshSurfaceKind = "ground" | "wall" | "roof" | "outer-ceiling";

/** Normals this far from horizontal (sine of the tilt, ~15°) face up or down, not sideways. */
const TILT = 0.26;
/** Triangles smaller than this (m²) carry no shape and are dropped. */
const MIN_AREA = 1e-4;
/** Downward faces within this height (m) of the lowest point are the ground plate. */
const GROUND_BAND = 0.5;
/** Vertices closer than this (m) are the same vertex when checking that the mesh is closed. */
const SNAP = 1e-3;

const CLASS_OF: Readonly<Record<MeshSurfaceKind, string>> = {
  ground: "con:GroundSurface",
  wall: "con:WallSurface",
  roof: "con:RoofSurface",
  "outer-ceiling": "con:OuterCeilingSurface",
};

export interface MeshBuildingInput {
  readonly objectid: string;
  /** Triangles in the database CRS, counter-clockwise seen from outside. */
  readonly triangles: readonly Triangle[];
  readonly lod: 2 | 3;
}

export interface MeshBuilding {
  readonly feature: NewFeature;
  /** Triangles kept per surface kind. */
  readonly counts: Readonly<Record<MeshSurfaceKind, number>>;
  readonly dropped: number;
  /** Whether the mesh is a closed shell, and so also the building's solid. */
  readonly closed: boolean;
}

/** The Building tree for a mesh, or why there is none. */
export function meshBuilding(
  input: MeshBuildingInput,
): { ok: true; building: MeshBuilding } | { ok: false; problem: string } {
  const { objectid, lod } = input;
  const kept = input.triangles.filter(
    (t) => t.every((p) => p.every(Number.isFinite)) && area(t) >= MIN_AREA,
  );
  if (kept.length === 0) return { ok: false, problem: "The mesh has no triangles with an area." };
  const minZ = kept.reduce((z, t) => Math.min(z, t[0][2], t[1][2], t[2][2]), Infinity);

  // Surfaces of one kind facing roughly the same way (eight compass sectors) form one feature.
  const groups = new Map<string, { kind: MeshSurfaceKind; triangles: Triangle[] }>();
  for (const t of kept) {
    const n = normal(t);
    const kind: MeshSurfaceKind =
      n[2] > TILT
        ? "roof"
        : n[2] < -TILT
          ? t.every((p) => p[2] - minZ <= GROUND_BAND)
            ? "ground"
            : "outer-ceiling"
          : "wall";
    const sector =
      kind === "ground" || n[2] > 1 - 1e-3
        ? 0
        : Math.round((Math.atan2(n[1], n[0]) / (2 * Math.PI)) * 8 + 8) % 8;
    const key = `${kind} ${sector}`;
    const group = groups.get(key) ?? { kind, triangles: [] };
    group.triangles.push(t);
    groups.set(key, group);
  }

  const counts: Record<MeshSurfaceKind, number> = {
    ground: 0,
    wall: 0,
    roof: 0,
    "outer-ceiling": 0,
  };
  const numbered = new Map<MeshSurfaceKind, number>();
  const surfaces = [...groups.values()]
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
    .map((g) => {
      const n = (numbered.get(g.kind) ?? 0) + 1;
      numbered.set(g.kind, n);
      counts[g.kind] += g.triangles.length;
      const id = `${objectid}-${g.kind}-${n}`;
      const polygons: NewPolygon[] = g.triangles.map((t, i) => ({
        objectid: `${id}-poly-${i + 1}`,
        exterior: [t[0], t[1], t[2], t[0]],
      }));
      return { id, kind: g.kind, polygons };
    });

  const closed = isClosed(kept);
  const feature: NewFeature = {
    objectid,
    className: "bldg:Building",
    geometries: closed
      ? [
          {
            property: `core:lod${lod}Solid`,
            lod: String(lod),
            geometry: {
              type: "Solid",
              objectid: `${objectid}-lod${lod}-solid`,
              shellObjectid: `${objectid}-lod${lod}-shell`,
              polygons: surfaces.flatMap((s) => s.polygons),
            },
          },
        ]
      : [],
    children: surfaces.map((s) => ({
      property: "core:boundary",
      feature: {
        objectid: s.id,
        className: CLASS_OF[s.kind],
        geometries: [
          {
            property: `core:lod${lod}MultiSurface`,
            lod: String(lod),
            geometry: {
              type: "MultiSurface",
              objectid: `${s.id}-lod${lod}-ms`,
              polygons: s.polygons,
            },
          },
        ],
        children: [],
      },
    })),
  };
  return {
    ok: true,
    building: { feature, counts, dropped: input.triangles.length - kept.length, closed },
  };
}

const ORDER: readonly MeshSurfaceKind[] = ["ground", "wall", "roof", "outer-ceiling"];

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const length = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);
const area = (t: Triangle) => length(cross(sub(t[1], t[0]), sub(t[2], t[0]))) / 2;
function normal(t: Triangle): Vec3 {
  const c = cross(sub(t[1], t[0]), sub(t[2], t[0]));
  const l = length(c);
  return [c[0] / l, c[1] / l, c[2] / l];
}

/** Every edge is used once in each direction: a closed, consistently oriented shell. */
function isClosed(triangles: readonly Triangle[]): boolean {
  const key = (p: Vec3) => p.map((c) => Math.round(c / SNAP)).join(",");
  const edges = new Map<string, number>();
  for (const t of triangles) {
    for (let i = 0; i < 3; i++) {
      const edge = `${key(t[i] as Vec3)}>${key(t[(i + 1) % 3] as Vec3)}`;
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
    }
  }
  for (const [edge, count] of edges) {
    const [a, b] = edge.split(">");
    if (count !== 1 || edges.get(`${b}>${a}`) !== 1) return false;
  }
  return true;
}
