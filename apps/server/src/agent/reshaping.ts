/**
 * Reshaping current features for `propose` (ADR-0017, ADR-0018): a roof corrected, a part or
 * building split along a cut, parts or buildings merged, boundary surfaces given another class. The kernel reads each feature's
 * surfaces as the editor's tools do and builds its new tree, so what a model proposes is what
 * a person would make with the tool, classified and valid (ADR-0006).
 */
import { MERGE, ROOF_CORRECTION, SPLIT, SURFACE_CLASS_CHANGE } from "@epsq/core";
import {
  classifySurfaces,
  correctRoof,
  cutFootprint,
  type ExistingSurface,
  joinable,
  KEPT_BY_CONTINUING,
  mergeParts,
  type PartShape,
  type ReadOptions,
  type Roof,
  readPart,
  type Shell3,
  splitPart,
  standingOpenings,
  type Vec2,
} from "@epsq/geometry";

/** A current feature: its row id and class; undefined when it has no current version. */
export type CurrentOf = (
  objectid: string,
) => Promise<{ readonly id: number; readonly className: string } | undefined>;

export interface ReshapeDeps {
  readonly current: CurrentOf;
  readonly surfaces: (id: number) => Promise<readonly ExistingSurface[] | undefined>;
  /** Its shell with its openings, read when it has an LoD 3 shell (ADR-0024). */
  readonly shell: (id: number) => Promise<Shell3 | undefined>;
  /** A fresh unique suffix for new objectids and ids. */
  readonly newId: () => string;
}

/** A domain operation ready to append, or what the model should fix. */
export type Proposed =
  | { readonly ok: true; readonly operation: { readonly name: string; readonly params: object } }
  | { readonly ok: false; readonly error: string };

/**
 * A roof from `{roof, eavesHeight, ridgeHeight?, ridgeAcross?, slopeReversed?}`, as the
 * tools take it.
 */
export function parseRoof(
  value: Readonly<Record<string, unknown>>,
): { ok: true; roof: Roof; eavesHeight: number } | { ok: false; error: string } {
  const type = value.roof;
  if (type !== "flat" && type !== "shed" && type !== "gable" && type !== "hip") {
    return { ok: false, error: "roof is flat, shed, gable or hip." };
  }
  const ridgeHeight = Number(value.ridgeHeight);
  const turned = value.ridgeAcross === true ? { ridgeAcross: true } : {};
  const roof: Roof =
    type === "flat"
      ? { type }
      : type === "hip"
        ? { type, ridgeHeight }
        : type === "gable"
          ? { type, ridgeHeight, ...turned }
          : {
              type,
              ridgeHeight,
              ...turned,
              ...(value.slopeReversed === true ? { slopeReversed: true } : {}),
            };
  return { ok: true, roof, eavesHeight: Number(value.eavesHeight) };
}

/**
 * What the tools read of a feature's shape, for `explain`: its footprint in the database CRS
 * and its heights above the ground; undefined when they cannot read it.
 */
export function shapeOf(surfaces: readonly ExistingSurface[] | undefined) {
  const read = surfaces === undefined ? undefined : readPart(surfaces);
  if (read?.ok !== true) return undefined;
  const { footprint, baseHeight, eavesHeight, ridgeHeight } = read.part;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    footprint: footprint.points.map(([x, y]) => [round(x), round(y)]),
    area: round(footprint.area),
    baseHeight: round(baseHeight),
    eavesHeight: round(eavesHeight),
    ridgeHeight: round(ridgeHeight),
  };
}

/** A current feature with what the tools read of its surfaces. */
async function readCurrent(
  deps: ReshapeDeps,
  objectid: string,
  options: ReadOptions,
): Promise<
  { ok: true; objectid: string; className: string; part: PartShape } | { ok: false; error: string }
> {
  const current = objectid === "" ? undefined : await deps.current(objectid);
  if (current === undefined)
    return { ok: false, error: `There is no current feature ${objectid}.` };
  const surfaces = await deps.surfaces(current.id);
  if (surfaces === undefined) return { ok: false, error: `${objectid} is not current.` };
  // Its openings as committed: the new shape carries them.
  const shell = surfaces.some((s) => s.lod3 === true) ? await deps.shell(current.id) : undefined;
  const standing = shell === undefined ? undefined : standingOpenings(shell);
  if (standing?.ok === false)
    return { ok: false, error: `${objectid}: ${messages(standing.problems)}` };
  const read = readPart(surfaces, options, standing?.openings);
  if (!read.ok) {
    const join = joinable(read.problems)
      ? " Ask the person whether to join them (joinCloseCorners: true)."
      : "";
    return { ok: false, error: `${objectid}: ${messages(read.problems)}${join}` };
  }
  return { ok: true, objectid, className: current.className, part: read.part };
}

/**
 * `{objectid, roof, eavesHeight, ridgeHeight?, ridgeAcross?, slopeReversed?}` → a
 * `reshape-feature`.
 */
export async function proposedRoof(
  deps: ReshapeDeps,
  value: Readonly<Record<string, unknown>>,
): Promise<Proposed> {
  const roof = parseRoof(value);
  if (!roof.ok) return roof;
  const read = await readCurrent(deps, text(value.objectid), joining(value));
  if (!read.ok) return read;
  const built = correctRoof({ ...read, ...roof, newId: () => `epsq-${deps.newId()}` });
  if (!built.ok) return { ok: false, error: messages(built.problems) };
  return {
    ok: true,
    operation: {
      name: "reshape-feature",
      params: { feature: built.feature, generator: { ...ROOF_CORRECTION, inputs: value } },
    },
  };
}

/**
 * `{objectid, classes: {surface objectid: class}}` → a `reshape-feature` in which each named
 * boundary surface of a current building or part is replaced by a new one of its new class.
 */
export async function proposedSurfaceClasses(
  deps: ReshapeDeps,
  value: Readonly<Record<string, unknown>>,
): Promise<Proposed> {
  const objectid = text(value.objectid);
  const classes = record(value.classes);
  if (!Object.values(classes).every((c) => typeof c === "string")) {
    return { ok: false, error: "classes maps surface objectids to class names." };
  }
  const current = objectid === "" ? undefined : await deps.current(objectid);
  if (current === undefined)
    return { ok: false, error: `There is no current feature ${objectid}.` };
  const shell = await deps.shell(current.id);
  if (shell === undefined) return { ok: false, error: `${objectid} is not current.` };
  const built = classifySurfaces({
    objectid,
    className: current.className,
    shell,
    classes: new Map(Object.entries(classes as Record<string, string>)),
    newId: () => `epsq-${deps.newId()}`,
  });
  if (!built.ok) {
    return { ok: false, error: built.problems.map((p) => `${p.objectid}: ${p.message}`).join(" ") };
  }
  return {
    ok: true,
    operation: {
      name: "reshape-feature",
      params: {
        feature: built.feature,
        generator: { ...SURFACE_CLASS_CHANGE, inputs: { classes } },
      },
    },
  };
}

/**
 * `{objectid, cut: [[x, y], [x, y]], left: roof, right: roof, continuing?}` → a
 * `split-feature`. Left and right are seen walking the cut from its first point; the larger
 * piece continues unless `continuing` says otherwise (ADR-0018).
 */
export async function proposedSplit(
  deps: ReshapeDeps,
  value: Readonly<Record<string, unknown>>,
): Promise<Proposed> {
  const cut: unknown[] = Array.isArray(value.cut) ? value.cut : [];
  const [a, b] = cut.filter(isPoint);
  if (cut.length !== 2 || a === undefined || b === undefined) {
    return { ok: false, error: "cut is two points [x, y] in the database CRS." };
  }
  const left = parseRoof(record(value.left));
  const right = parseRoof(record(value.right));
  if (!left.ok) return { ok: false, error: `left: ${left.error}` };
  if (!right.ok) return { ok: false, error: `right: ${right.error}` };
  const side = value.continuing;
  if (side !== undefined && side !== "left" && side !== "right") {
    return { ok: false, error: "continuing is left or right." };
  }
  const read = await readCurrent(deps, text(value.objectid), joining(value));
  if (!read.ok) return read;
  const pieces = cutFootprint(read.part.footprint, [a, b]);
  if (!pieces.ok) return { ok: false, error: messages(pieces.problems) };
  const { left: l, right: r } = pieces.pieces;
  const built = splitPart({
    ...read,
    cut: [a, b],
    continuing: side ?? (r.area > l.area ? "right" : "left"),
    roofs: { left, right },
    newObjectid: `epsq-${deps.newId()}`,
    newId: () => `epsq-${deps.newId()}`,
  });
  if (!built.ok) return { ok: false, error: messages(built.problems) };
  return {
    ok: true,
    operation: {
      name: "split-feature",
      params: {
        feature: built.continuing,
        pieces: [built.created],
        notInherited: [...KEPT_BY_CONTINUING],
        generator: { ...SPLIT, inputs: value },
      },
    },
  };
}

/**
 * `{objectids, roof, eavesHeight, ridgeHeight?, ridgeAcross?, slopeReversed?, continuing?}` → a
 * `merge-features`; the largest continues unless `continuing` names another (ADR-0018).
 */
export async function proposedMerge(
  deps: ReshapeDeps,
  value: Readonly<Record<string, unknown>>,
): Promise<Proposed> {
  const objectids = Array.isArray(value.objectids) ? value.objectids.map(text) : [];
  if (objectids.length < 2 || new Set(objectids).size !== objectids.length) {
    return { ok: false, error: "objectids names two or more different features." };
  }
  const roof = parseRoof(value);
  if (!roof.ok) return roof;
  const reads = [];
  for (const objectid of objectids) {
    const read = await readCurrent(deps, objectid, joining(value));
    if (!read.ok) return read;
    reads.push(read);
  }
  const named = text(value.continuing);
  const largest = reads.reduce((a, b) => (b.part.footprint.area > a.part.footprint.area ? b : a));
  const continuing = named === "" ? largest : reads.find((r) => r.objectid === named);
  if (continuing === undefined) return { ok: false, error: "continuing is one of objectids." };
  const others = reads.filter((r) => r !== continuing);
  if (others.some((r) => r.className !== continuing.className)) {
    return { ok: false, error: "Only features of one class are merged." };
  }
  const built = mergeParts({
    ...continuing,
    merged: others.map((r) => r.part),
    ...roof,
    newId: () => `epsq-${deps.newId()}`,
  });
  if (!built.ok) return { ok: false, error: messages(built.problems) };
  return {
    ok: true,
    operation: {
      name: "merge-features",
      params: {
        feature: built.feature,
        merged: others.map((r) => r.objectid),
        generator: { ...MERGE, inputs: value },
      },
    },
  };
}

const joining = (value: Readonly<Record<string, unknown>>): ReadOptions => ({
  joinCloseCorners: value.joinCloseCorners === true,
});
const isPoint = (p: unknown): p is Vec2 =>
  Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number" && Number.isFinite(n));
const messages = (problems: readonly { readonly message: string }[]) =>
  problems.map((p) => p.message).join(" ");
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const record = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
