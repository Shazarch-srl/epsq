/**
 * New features as the `create-feature` operation records them (ADR-0012): a tree with every
 * class, property name, objectid and coordinate spelled out, so replay is exact. Class and
 * property names come from the geometry tool that built the tree; the registry checks them
 * when committing.
 */
import type { Vec3 } from "@groma/geometry";

/** A planar polygon in the database CRS; rings are closed (first point = last point). */
export interface NewPolygon {
  readonly objectid: string;
  readonly exterior: readonly Vec3[];
  readonly interiors?: readonly (readonly Vec3[])[];
}

export type NewGeometry =
  | {
      readonly type: "MultiSurface";
      readonly objectid: string;
      readonly polygons: readonly NewPolygon[];
    }
  | {
      /** One closed shell. Polygons shared with boundary surfaces repeat their objectid. */
      readonly type: "Solid";
      readonly objectid: string;
      readonly shellObjectid: string;
      readonly polygons: readonly NewPolygon[];
    };

export interface NewFeature {
  readonly objectid: string;
  /** Qualified class name, e.g. `bldg:Building`. */
  readonly className: string;
  readonly geometries: readonly {
    /** Qualified geometry property, e.g. `core:lod2Solid`. */
    readonly property: string;
    readonly lod: string;
    readonly geometry: NewGeometry;
  }[];
  /** Contained features, e.g. boundary surfaces under `core:boundary`. */
  readonly children: readonly {
    readonly property: string;
    readonly feature: NewFeature;
  }[];
}

export interface CreateFeatureParams {
  readonly feature: NewFeature;
  /** How the tree was made, for provenance only; never re-run. */
  readonly generator?: {
    readonly tool: string;
    readonly version: string;
    readonly inputs: Readonly<Record<string, unknown>>;
  };
}

export interface RevertCreationParams {
  readonly objectid: string;
}

const QUALIFIED = /^[A-Za-z][\w-]*:[A-Za-z_][\w.-]*$/;
const MAX_FEATURES = 2_000;
const MAX_POLYGONS = 20_000;
const MAX_DEPTH = 3;

/** Every feature objectid in a tree, the root first. */
export function featureObjectids(feature: NewFeature): string[] {
  return [feature.objectid, ...feature.children.flatMap((c) => featureObjectids(c.feature))];
}

/** Why `params` is not a well-formed `create-feature`, or undefined when it is. */
export function creationProblem(params: Record<string, unknown>): string | undefined {
  const { feature, generator } = params;
  if (generator !== undefined) {
    if (
      !isRecord(generator) ||
      typeof generator.tool !== "string" ||
      typeof generator.version !== "string" ||
      !isRecord(generator.inputs)
    ) {
      return "generator must have a tool, a version and inputs.";
    }
  }
  const counts = { features: 0, polygons: 0 };
  const problem = featureProblem(feature, 0, counts);
  if (problem !== undefined) return problem;
  const ids = featureObjectids(feature as NewFeature);
  if (new Set(ids).size !== ids.length) return "Feature objectids must be unique.";
  return undefined;
}

function featureProblem(
  value: unknown,
  depth: number,
  counts: { features: number; polygons: number },
): string | undefined {
  if (depth > MAX_DEPTH) return "Features are nested too deeply.";
  if (!isRecord(value)) return "A feature must be an object.";
  if (++counts.features > MAX_FEATURES) return `At most ${MAX_FEATURES} features at once.`;
  const { objectid, className, geometries, children } = value;
  if (!isId(objectid)) return "Each feature needs an objectid.";
  if (typeof className !== "string" || !QUALIFIED.test(className)) {
    return "className must be qualified, such as bldg:Building.";
  }
  if (!Array.isArray(geometries) || !Array.isArray(children)) {
    return "A feature lists its geometries and children.";
  }
  for (const g of geometries as unknown[]) {
    if (!isRecord(g) || typeof g.property !== "string" || !QUALIFIED.test(g.property)) {
      return "Each geometry needs a qualified property name.";
    }
    if (typeof g.lod !== "string" || !/^[0-4]$/.test(g.lod)) return "lod must be 0 to 4.";
    const problem = geometryProblem(g.geometry, counts);
    if (problem !== undefined) return problem;
  }
  for (const c of children as unknown[]) {
    if (!isRecord(c) || typeof c.property !== "string" || !QUALIFIED.test(c.property)) {
      return "Each child needs a qualified property name.";
    }
    const problem = featureProblem(c.feature, depth + 1, counts);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

function geometryProblem(
  value: unknown,
  counts: { features: number; polygons: number },
): string | undefined {
  if (!isRecord(value) || (value.type !== "MultiSurface" && value.type !== "Solid")) {
    return "A geometry is a MultiSurface or a Solid.";
  }
  if (!isId(value.objectid)) return "Each geometry needs an objectid.";
  if (value.type === "Solid" && !isId(value.shellObjectid))
    return "A solid's shell needs an objectid.";
  const { polygons } = value;
  if (!Array.isArray(polygons) || polygons.length === 0) return "A geometry needs polygons.";
  counts.polygons += polygons.length;
  if (counts.polygons > MAX_POLYGONS) return `At most ${MAX_POLYGONS} polygons at once.`;
  for (const p of polygons as unknown[]) {
    if (!isRecord(p) || !isId(p.objectid)) return "Each polygon needs an objectid.";
    const rings = [p.exterior, ...(Array.isArray(p.interiors) ? p.interiors : [])];
    if (p.interiors !== undefined && !Array.isArray(p.interiors))
      return "interiors must be a list.";
    if (!rings.every(isRing)) {
      return "Each ring is a closed list of at least 4 [x, y, z] points.";
    }
  }
  return undefined;
}

function isRing(value: unknown): boolean {
  if (!Array.isArray(value) || value.length < 4) return false;
  if (!value.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) {
    return false;
  }
  const first = value[0] as number[];
  const last = value[value.length - 1] as number[];
  return first.every((c, i) => c === last[i]);
}

const isId = (value: unknown): value is string => typeof value === "string" && value !== "";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
