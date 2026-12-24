/**
 * The `create-feature` operation (ADR-0012) records a feature tree as a geometry tool built it
 * (`NewFeature`, from `@epsq/geometry`), so replay is exact. The registry checks class and
 * property names when committing.
 */
import { CONSTRUCTION_CLASS, mainPartId, type NewFeature } from "@epsq/geometry";
import { isSubclass, label, partRelation, type Registry } from "@epsq/schema";

export type { NewFeature, NewGeometry, NewPolygon } from "@epsq/geometry";

export interface CreateFeatureParams {
  readonly feature: NewFeature;
  /** How the tree was made, for provenance only; never re-run. */
  readonly generator?: {
    readonly tool: string;
    readonly version: string;
    readonly inputs: Readonly<Record<string, unknown>>;
  };
}

/**
 * The generator of buildings imported from footprints. Its inputs are the editor's building
 * tool's (footprint, heights, roof, LoD) plus where they came from, so the tool can reshape them.
 */
export const FOOTPRINT_IMPORT = { tool: "epsq footprint import", version: "1" } as const;

/**
 * The generator of features imported from a CityGML file (ADR-0038). Its inputs name the file
 * and what of it the feature does not hold (`LeftOut`), which the review reports.
 */
export const CITYGML_IMPORT = { tool: "epsq citygml import", version: "1" } as const;

/** Content of an imported file that EPSq did not keep, counted where it is the same. */
export interface LeftOut {
  /** What it is, as the file names it: `bldg:address`, `gml:CompositeSurface`. */
  readonly what: string;
  /** Why it is not kept, a clause for the person: "EPSq does not write addresses yet". */
  readonly why: string;
  readonly count: number;
  /** The feature the first one is on; unset for content of the file itself. */
  readonly objectid?: string;
}

/** Plain words for left-out content; a name outside the registry's namespaces stays as it is. */
export const leftOutName = ({ what }: Pick<LeftOut, "what">) =>
  /^[a-z]+:/i.test(what) ? label(what) : what;

export interface RevertCreationParams {
  readonly objectid: string;
}

/**
 * The `reshape-feature` operation (ADR-0017): the new geometry of a current feature, as a
 * tree a geometry tool built. A contained feature keeping the objectid of a current one
 * continues it; one with a new objectid is created; a current one under a property the tree
 * uses that the tree leaves out is terminated. Same shape as `create-feature`.
 */
export type ReshapeFeatureParams = CreateFeatureParams;

/**
 * The `split-feature` operation (ADR-0018): a current feature cut in pieces. `feature` is the
 * piece that continues it (its new tree, as for a reshape); `pieces` are created next to it,
 * under the same parent. They inherit its attributes except the properties in `notInherited`,
 * which the tool names (geometry tools may name CityGML properties; core may not).
 */
export interface SplitFeatureParams extends CreateFeatureParams {
  readonly pieces: readonly NewFeature[];
  readonly notInherited: readonly string[];
}

/**
 * The `merge-features` operation (ADR-0018): current features joined into one. `feature` is
 * the new tree of the one that continues; the features in `merged` end in it.
 */
export interface MergeFeaturesParams extends CreateFeatureParams {
  readonly merged: readonly string[];
}

/** Add parts to the named version of an existing feature, recording the prepared result. */
export interface AddBuildingPartsParams extends CreateFeatureParams {
  readonly baseVersion: number;
  readonly parts: readonly NewFeature[];
  readonly virtual: boolean;
}

/**
 * The parts the part tool adds to a feature of `className`: those of a construction that
 * contains parts of its own kind, as the registry relates them (ADR-0027); undefined otherwise.
 */
export function constructionParts(registry: Registry, className: string) {
  return isSubclass(registry, className, CONSTRUCTION_CLASS)
    ? partRelation(registry, className)
    : undefined;
}

export const ADD_BUILDING_PARTS = { tool: "epsq building parts", version: "1" } as const;

/** New parts in an extension, including the first part when the old envelope moves into it. */
export function buildingPartCreations(extension: AddBuildingPartsParams): NewFeature[] {
  const first = extension.parts[0];
  const main = first === undefined ? undefined : mainPartId(first.objectid);
  const added = new Set(extension.parts.map((p) => p.objectid));
  return extension.feature.children.flatMap(({ feature }) =>
    added.has(feature.objectid)
      ? [feature]
      : feature.objectid === main
        ? [{ ...feature, children: [] }]
        : [],
  );
}

/** The merge tool (ADR-0018); its inputs are which feature continues and its roof. */
export const MERGE = { tool: "epsq merge", version: "1" } as const;

/** The split tool (ADR-0018); its inputs are the cut, which piece continues and their roofs. */
export const SPLIT = { tool: "epsq split", version: "1" } as const;

/** The opening tool (ADR-0024); its inputs are the wall and its openings. */
export const OPENINGS = { tool: "epsq openings", version: "1" } as const;

/** The roof tool (ADR-0017, rule B); its inputs are the roof, the eaves and the ridge. */
export const ROOF_CORRECTION = { tool: "epsq roof correction", version: "1" } as const;

/** The surface class tool (ADR-0017); its inputs are the new class of each surface it changes. */
export const SURFACE_CLASS_CHANGE = { tool: "epsq surface classes", version: "1" } as const;

const QUALIFIED = /^[A-Za-z][\w-]*:[A-Za-z_][\w.-]*$/;
const MAX_FEATURES = 2_000;
const MAX_POLYGONS = 20_000;
/** Deep enough for an imported building: part, storey, unit, room, wall, door. */
const MAX_DEPTH = 8;
const MAX_PIECES = 10;

/** Every feature objectid in a tree, the root first. */
export function featureObjectids(feature: NewFeature): string[] {
  return [feature.objectid, ...feature.children.flatMap((c) => featureObjectids(c.feature))];
}

/** Every reference in a tree: who names whom, through which property. */
export function featureReferences(
  feature: NewFeature,
): { readonly from: NewFeature; readonly property: string; readonly objectid: string }[] {
  return [
    ...(feature.references ?? []).map((r) => ({ from: feature, ...r })),
    ...feature.children.flatMap((c) => featureReferences(c.feature)),
  ];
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

/** Why `params` is not a well-formed `split-feature`, or undefined when it is. */
export function splitProblem(params: Record<string, unknown>): string | undefined {
  const problem = creationProblem(params);
  if (problem !== undefined) return problem;
  const { pieces, notInherited } = params;
  if (!Array.isArray(pieces) || pieces.length === 0 || pieces.length > MAX_PIECES) {
    return `pieces must list 1 to ${MAX_PIECES} new features.`;
  }
  for (const piece of pieces as unknown[]) {
    const pieceProblem = creationProblem({ feature: piece });
    if (pieceProblem !== undefined) return pieceProblem;
  }
  if (
    !Array.isArray(notInherited) ||
    !notInherited.every((n) => typeof n === "string" && QUALIFIED.test(n))
  ) {
    return "notInherited must list qualified property names.";
  }
  const ids = [params.feature, ...pieces].flatMap((f) => featureObjectids(f as NewFeature));
  if (new Set(ids).size !== ids.length) return "Feature objectids must be unique.";
  return undefined;
}

/** Why `params` is not a well-formed `merge-features`, or undefined when it is. */
export function mergeProblem(params: Record<string, unknown>): string | undefined {
  const problem = creationProblem(params);
  if (problem !== undefined) return problem;
  const { merged } = params;
  const own = (params.feature as NewFeature).objectid;
  if (
    !Array.isArray(merged) ||
    merged.length === 0 ||
    merged.length > MAX_PIECES ||
    !merged.every((id) => isId(id) && id !== own) ||
    new Set(merged).size !== merged.length
  ) {
    return `merged must list 1 to ${MAX_PIECES} other features, each once.`;
  }
  return undefined;
}

/** Why a building-parts operation does not have the expected journal shape. */
export function buildingPartsProblem(params: Record<string, unknown>): string | undefined {
  const problem = creationProblem(params);
  if (problem !== undefined) return problem;
  const { baseVersion, parts, virtual } = params;
  if (
    typeof baseVersion !== "number" ||
    !Number.isSafeInteger(baseVersion) ||
    baseVersion < 1 ||
    typeof virtual !== "boolean" ||
    !Array.isArray(parts) ||
    parts.length < 1 ||
    parts.length > MAX_FEATURES
  ) {
    return `A building version, 1 to ${MAX_FEATURES} new parts and the contact type are required.`;
  }
  for (const part of parts as unknown[]) {
    const invalid = creationProblem({ feature: part });
    if (invalid !== undefined) return invalid;
  }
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
  const { references } = value;
  if (
    references !== undefined &&
    !(
      Array.isArray(references) &&
      references.every(
        (r) =>
          isRecord(r) &&
          typeof r.property === "string" &&
          QUALIFIED.test(r.property) &&
          isId(r.objectid),
      )
    )
  ) {
    return "references must name a qualified property and an objectid each.";
  }
  const { emptied } = value;
  if (
    emptied !== undefined &&
    !(Array.isArray(emptied) && emptied.every((e) => typeof e === "string" && QUALIFIED.test(e)))
  ) {
    return "emptied must list qualified property names.";
  }
  const { endsBelowLod } = value;
  if (
    endsBelowLod !== undefined &&
    (typeof endsBelowLod !== "string" || !/^[1-4]$/.test(endsBelowLod))
  ) {
    return "endsBelowLod must be 1 to 4.";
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
