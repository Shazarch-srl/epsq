/**
 * Domain operations: the only way the model changes (ADR-0004). Each is recorded in the
 * change set's journal by name and JSON parameters, so they are parsed back from JSON here.
 */
import { isGeneric, type NamedPropertyInput, type PropertyInput } from "@epsq/schema";
import type { Operation } from "./change-set.ts";
import { type ChangeClassParams, classChangeProblem, collectClassChanges } from "./class-change.ts";
import {
  type AddBuildingPartsParams,
  buildingPartCreations,
  buildingPartsProblem,
  type CreateFeatureParams,
  creationProblem,
  featureObjectids,
  type MergeFeaturesParams,
  mergeProblem,
  type NewFeature,
  type ReshapeFeatureParams,
  type RevertCreationParams,
  type SplitFeatureParams,
  SURFACE_CLASS_CHANGE,
  splitProblem,
} from "./creation.ts";
import type { RemoveFeatureParams } from "./removal.ts";
import { err, ok, type Result } from "./result.ts";
import { type RevertTextureParams, type TextureSurfaceParams, textureProblem } from "./texture.ts";

/** Replace every value of one property on a set of features. Empty `values` removes it. */
export interface SetPropertyParams {
  readonly objectids: readonly string[];
  /** Qualified property name, e.g. `bldg:function`. */
  readonly property: string;
  readonly values: readonly PropertyInput[];
  /**
   * Where the change set's sources state these values (a record, a page, a passage), for the
   * reviewer to check them there. A model must give it (ADR-0035).
   */
  readonly evidence?: string;
}

/** Most characters of a value's evidence: a reference into a source, not a copy of it. */
export const MAX_EVIDENCE = 1000;

/** Drop pending edits of one property, as if they had never been made. */
export interface RevertPropertyParams {
  readonly objectids: readonly string[];
  readonly property: string;
}

export type DomainOperation =
  | { readonly name: "set-property"; readonly params: SetPropertyParams }
  | { readonly name: "revert-property"; readonly params: RevertPropertyParams }
  | { readonly name: "create-feature"; readonly params: CreateFeatureParams }
  | { readonly name: "revert-creation"; readonly params: RevertCreationParams }
  | { readonly name: "reshape-feature"; readonly params: ReshapeFeatureParams }
  | { readonly name: "revert-reshape"; readonly params: RevertCreationParams }
  | { readonly name: "split-feature"; readonly params: SplitFeatureParams }
  | { readonly name: "revert-split"; readonly params: RevertCreationParams }
  | { readonly name: "merge-features"; readonly params: MergeFeaturesParams }
  | { readonly name: "revert-merge"; readonly params: RevertCreationParams }
  | { readonly name: "add-building-parts"; readonly params: AddBuildingPartsParams }
  | { readonly name: "revert-building-parts"; readonly params: RevertCreationParams }
  | { readonly name: "texture-surface"; readonly params: TextureSurfaceParams }
  | { readonly name: "revert-texture"; readonly params: RevertTextureParams }
  | { readonly name: "change-feature-class"; readonly params: ChangeClassParams }
  | { readonly name: "revert-class-change"; readonly params: RevertCreationParams }
  | { readonly name: "remove-feature"; readonly params: RemoveFeatureParams }
  | { readonly name: "revert-removal"; readonly params: RevertCreationParams };

/** The operations that give a current feature a new tree (ADR-0017, ADR-0018). */
export type TreeOperation = Extract<
  DomainOperation,
  { readonly name: "reshape-feature" | "split-feature" | "merge-features" | "add-building-parts" }
>;

const REVERTS: Readonly<Record<string, TreeOperation["name"]>> = {
  "revert-reshape": "reshape-feature",
  "revert-split": "split-feature",
  "revert-merge": "merge-features",
  "revert-building-parts": "add-building-parts",
};

export type OperationError =
  | { readonly code: "unknown-operation"; readonly name: string }
  | { readonly code: "invalid-params"; readonly message: string };

/** Most features one operation may touch; bulk edits larger than this are split. */
export const MAX_OBJECTIDS = 10_000;
/** A group lists its members as values of one property (ADR-0019), so as many as features. */
const MAX_VALUES = MAX_OBJECTIDS;
const MAX_DEPTH = 4;
const QUALIFIED = /^[A-Za-z][\w-]*:[A-Za-z_][\w.-]*$/;

/** Check an operation's shape. Whether it fits the schema is the validator's job. */
export function parseOperation(
  name: string,
  params: unknown,
): Result<DomainOperation, OperationError> {
  const invalid = (message: string) => err({ code: "invalid-params" as const, message });
  if (name === "remove-feature" || name === "revert-removal") {
    if (!isRecord(params)) return invalid("Parameters must be an object.");
    const { objectid, baseVersion } = params;
    if (typeof objectid !== "string" || objectid.trim() === "")
      return invalid("objectid is required.");
    if (name === "revert-removal") return ok({ name, params: { objectid } });
    if (typeof baseVersion !== "number" || !Number.isSafeInteger(baseVersion) || baseVersion < 1) {
      return invalid("baseVersion must identify the current feature version.");
    }
    return ok({ name, params: { objectid, baseVersion } });
  }
  if (name === "change-feature-class" || name === "revert-class-change") {
    if (!isRecord(params)) return invalid("Parameters must be an object.");
    if (name === "revert-class-change") {
      const { objectid } = params;
      if (typeof objectid !== "string" || objectid === "") return invalid("objectid is required.");
      return ok({ name, params: { objectid } });
    }
    const problem = classChangeProblem(params);
    if (problem !== undefined) return invalid(problem);
    const { objectid, baseVersion, className, newObjectid, dropped } =
      params as unknown as ChangeClassParams;
    return ok({ name, params: { objectid, baseVersion, className, newObjectid, dropped } });
  }
  if (name === "texture-surface" || name === "revert-texture") {
    if (!isRecord(params)) return invalid("Parameters must be an object.");
    const problem = textureProblem(params);
    if (problem !== undefined) return invalid(problem);
    const { objectid, theme, image } = params as unknown as TextureSurfaceParams;
    return name === "revert-texture"
      ? ok({ name, params: { objectid, theme } })
      : ok({ name, params: { objectid, theme, ...(image === undefined ? {} : { image }) } });
  }
  if (
    name === "create-feature" ||
    name === "revert-creation" ||
    name === "reshape-feature" ||
    name === "revert-reshape" ||
    name === "split-feature" ||
    name === "revert-split" ||
    name === "merge-features" ||
    name === "revert-merge" ||
    name === "add-building-parts" ||
    name === "revert-building-parts"
  ) {
    if (!isRecord(params)) return invalid("Parameters must be an object.");
    if (
      name === "revert-creation" ||
      name === "revert-reshape" ||
      name === "revert-split" ||
      name === "revert-merge" ||
      name === "revert-building-parts"
    ) {
      const { objectid } = params;
      if (typeof objectid !== "string" || objectid === "") return invalid("objectid is required.");
      return ok({ name, params: { objectid } });
    }
    if (name === "add-building-parts") {
      const problem = buildingPartsProblem(params);
      if (problem !== undefined) return invalid(problem);
      return ok({ name, params: params as unknown as AddBuildingPartsParams });
    }
    if (name === "merge-features") {
      const problem = mergeProblem(params);
      if (problem !== undefined) return invalid(problem);
      return ok({ name, params: params as unknown as MergeFeaturesParams });
    }
    if (name === "split-feature") {
      const problem = splitProblem(params);
      if (problem !== undefined) return invalid(problem);
      return ok({ name, params: params as unknown as SplitFeatureParams });
    }
    const problem = creationProblem(params);
    if (problem !== undefined) return invalid(problem);
    return ok({ name, params: params as unknown as CreateFeatureParams });
  }
  if (name !== "set-property" && name !== "revert-property") {
    return err({ code: "unknown-operation", name });
  }
  if (!isRecord(params)) return invalid("Parameters must be an object.");
  const { objectids, property, values } = params;
  if (
    !Array.isArray(objectids) ||
    objectids.length === 0 ||
    objectids.length > MAX_OBJECTIDS ||
    !objectids.every((id) => typeof id === "string" && id !== "")
  ) {
    return invalid(`objectids must list 1 to ${MAX_OBJECTIDS} feature object ids.`);
  }
  if (new Set(objectids).size !== objectids.length) return invalid("objectids repeat a feature.");
  if (typeof property !== "string" || !(QUALIFIED.test(property) || isGeneric(property))) {
    return invalid("property must be a qualified name such as bldg:function.");
  }
  if (name === "revert-property") return ok({ name, params: { objectids, property } });
  if (!Array.isArray(values) || values.length > MAX_VALUES) {
    return invalid(`values must be a list of at most ${MAX_VALUES} values.`);
  }
  const problem = values.map((v) => inputProblem(v, 0)).find((p) => p !== undefined);
  if (problem !== undefined) return invalid(problem);
  const { evidence } = params;
  if (
    evidence !== undefined &&
    (typeof evidence !== "string" || evidence.trim() === "" || evidence.length > MAX_EVIDENCE)
  ) {
    return invalid(
      `evidence must say in at most ${MAX_EVIDENCE} characters where a source states the values.`,
    );
  }
  return ok({
    name,
    params: {
      objectids,
      property,
      values: values as PropertyInput[],
      ...(evidence === undefined ? {} : { evidence: evidence.trim() }),
    },
  });
}

/** What a change set ends up setting on one property of one feature, and on what evidence. */
export interface PropertyEdit {
  readonly values: readonly PropertyInput[];
  readonly evidence?: string;
}

/**
 * The value each edited property ends up with, per feature: later operations win, and a
 * revert drops the property (and the feature, when nothing else of it is edited). Removing a
 * created feature drops its edits too, or the commit would edit a feature that is not there.
 * Operations come from a journal, so they were parsed when appended.
 */
export function collectEdits(
  operations: readonly Pick<Operation, "name" | "params">[],
): Map<string, Map<string, readonly PropertyInput[]>> {
  return new Map(
    [...collectPropertyEdits(operations)].map(([objectid, byProperty]) => [
      objectid,
      new Map([...byProperty].map(([property, edit]) => [property, edit.values])),
    ]),
  );
}

/** As `collectEdits`, each value with the evidence its operation gave. */
export function collectPropertyEdits(
  operations: readonly Pick<Operation, "name" | "params">[],
): Map<string, Map<string, PropertyEdit>> {
  const edits = new Map<string, Map<string, PropertyEdit>>();
  // The pieces of each pending split: when the split goes, so do their edits.
  const trees = new Map<string, TreeOperation>();
  const creations = new Map<string, NewFeature>();
  for (const operation of operations) {
    const parsed = parseOperation(operation.name, operation.params);
    if (!parsed.ok) throw new Error(`Journal holds an invalid operation: ${operation.name}`);
    const parsedOperation = parsed.value;
    if (parsedOperation.name === "create-feature" || parsedOperation.name === "revert-creation") {
      const next =
        parsedOperation.name === "create-feature" ? parsedOperation.params.feature : undefined;
      const root =
        parsedOperation.name === "create-feature"
          ? parsedOperation.params.feature.objectid
          : parsedOperation.params.objectid;
      const previous = creations.get(root);
      if (previous !== undefined) {
        const kept = new Set(next === undefined ? [] : featureObjectids(next));
        for (const id of featureObjectids(previous)) if (!kept.has(id)) edits.delete(id);
      }
      if (next === undefined) {
        edits.delete(root);
        creations.delete(root);
      } else creations.set(root, next);
      continue;
    }
    const objectid = treeTarget(parsedOperation);
    if (objectid !== undefined) {
      const before = piecesOf(trees.get(objectid));
      applyTree(trees, parsedOperation);
      const after = new Set(piecesOf(trees.get(objectid)));
      for (const id of before) if (!after.has(id)) edits.delete(id);
      continue;
    }
    if (parsedOperation.name !== "set-property" && parsedOperation.name !== "revert-property") {
      continue;
    }
    for (const objectid of parsedOperation.params.objectids) {
      const byProperty = edits.get(objectid) ?? new Map<string, PropertyEdit>();
      if (parsedOperation.name === "set-property") {
        const { property, values, evidence } = parsedOperation.params;
        byProperty.set(property, evidence === undefined ? { values } : { values, evidence });
      } else {
        byProperty.delete(parsedOperation.params.property);
      }
      if (byProperty.size === 0) edits.delete(objectid);
      else edits.set(objectid, byProperty);
    }
  }
  return edits;
}

/**
 * The features a change set creates, by root objectid: a later creation of the same objectid
 * replaces an earlier one, and `revert-creation` drops it.
 */
export function collectCreations(
  operations: readonly Pick<Operation, "name" | "params">[],
): Map<string, NewFeature> {
  return new Map([...collectGenerated(operations)].map(([id, made]) => [id, made.feature]));
}

/** As `collectCreations`, each feature with how it was made. */
export function collectGenerated(
  operations: readonly Pick<Operation, "name" | "params">[],
): Map<string, CreateFeatureParams> {
  const creations = new Map<string, CreateFeatureParams>();
  for (const operation of operations) {
    const parsed = parseOperation(operation.name, operation.params);
    if (!parsed.ok) throw new Error(`Journal holds an invalid operation: ${operation.name}`);
    const { name, params } = parsed.value;
    if (name === "create-feature") creations.set(params.feature.objectid, params);
    if (name === "revert-creation") creations.delete(params.objectid);
  }
  return creations;
}

/**
 * What a change set does to the shape of each current feature, by objectid: its last reshape,
 * split or merge (ADR-0017, ADR-0018). A later one replaces an earlier one of any kind; a
 * revert drops only its own kind.
 */
export function collectTrees(
  operations: readonly Pick<Operation, "name" | "params">[],
): Map<string, TreeOperation> {
  const trees = new Map<string, TreeOperation>();
  for (const operation of operations) {
    const parsed = parseOperation(operation.name, operation.params);
    if (!parsed.ok) throw new Error(`Journal holds an invalid operation: ${operation.name}`);
    applyTree(trees, parsed.value);
  }
  return trees;
}

/**
 * The tree `operations` give `objectid`: the tree when the tool named `tool` made it, "other"
 * when another tool did, undefined when they reshape it not at all.
 */
export function pendingReshape(
  operations: readonly Pick<Operation, "name" | "params">[],
  objectid: string,
  tool: string,
): NewFeature | "other" | undefined {
  const tree = collectTrees(operations).get(objectid);
  if (tree === undefined) return undefined;
  return tree.name === "reshape-feature" && tree.params.generator?.tool === tool
    ? tree.params.feature
    : "other";
}

/** The current features a change set reshapes, with their new trees (ADR-0017). */
export function collectReshapes(
  operations: readonly Pick<Operation, "name" | "params">[],
): Map<string, NewFeature> {
  return new Map(
    [...collectTrees(operations)].flatMap(([id, op]) =>
      op.name === "reshape-feature" || op.name === "add-building-parts"
        ? [[id, op.params.feature] as const]
        : [],
    ),
  );
}

/**
 * The new classes a change set gives surfaces with the surface class tool, by the reshaped
 * feature's objectid, then by the surface's: the tool's recorded inputs, which a later use of
 * the tool on the same feature continues. A later reshape of another kind replaces them.
 */
export function collectSurfaceClasses(
  operations: readonly Pick<Operation, "name" | "params">[],
): Map<string, ReadonlyMap<string, string>> {
  return new Map(
    [...collectTrees(operations)].flatMap(([id, op]) => {
      const generator = op.name === "reshape-feature" ? op.params.generator : undefined;
      if (generator?.tool !== SURFACE_CLASS_CHANGE.tool) return [];
      const { classes } = generator.inputs;
      if (!isRecord(classes) || !Object.values(classes).every((c) => typeof c === "string")) {
        throw new Error(`Journal holds surface classes of ${id} that are not class names`);
      }
      return [[id, new Map(Object.entries(classes as Record<string, string>))] as const];
    }),
  );
}

/** The existing buildings a change set makes larger. */
export function collectBuildingParts(
  operations: readonly Pick<Operation, "name" | "params">[],
): Map<string, AddBuildingPartsParams> {
  return new Map(
    [...collectTrees(operations)].flatMap(([id, op]) =>
      op.name === "add-building-parts" ? [[id, op.params] as const] : [],
    ),
  );
}

/** The current features a change set splits (ADR-0018). */
export function collectSplits(
  operations: readonly Pick<Operation, "name" | "params">[],
): Map<string, SplitFeatureParams> {
  return new Map(
    [...collectTrees(operations)].flatMap(([id, op]) =>
      op.name === "split-feature" ? [[id, op.params] as const] : [],
    ),
  );
}

/** The current features a change set merges others into, by the one that continues (ADR-0018). */
export function collectMerges(
  operations: readonly Pick<Operation, "name" | "params">[],
): Map<string, MergeFeaturesParams> {
  return new Map(
    [...collectTrees(operations)].flatMap(([id, op]) =>
      op.name === "merge-features" ? [[id, op.params] as const] : [],
    ),
  );
}

/**
 * Why an operation cannot join a change set because of a class change (ADR-0028): a class
 * change is the only operation on its feature, which ends with it.
 */
export function classChangeConflict(
  operations: readonly Pick<Operation, "name" | "params">[],
  operation: DomainOperation,
): string | undefined {
  const changes = collectClassChanges(operations);
  if (operation.name === "change-feature-class") {
    const { objectid } = operation.params;
    const merged = [...collectMerges(operations).values()].flatMap((m) => m.merged);
    const other =
      collectEdits(operations).has(objectid) ||
      collectTrees(operations).has(objectid) ||
      merged.includes(objectid);
    return other
      ? "This change set already changes this feature another way: its class changes alone."
      : undefined;
  }
  const touched = [
    ...(operation.name === "set-property" ? operation.params.objectids : []),
    ...(operation.name === "merge-features" ? operation.params.merged : []),
    treeTarget(operation),
  ];
  const ending = touched.find((id) => id !== undefined && changes.has(id));
  return ending === undefined
    ? undefined
    : `${ending} ends with its class change in this change set: change the feature that takes its place once it is committed.`;
}

/** The feature whose tree an operation sets or drops, if it does. */
export function treeTarget(operation: DomainOperation): string | undefined {
  if (
    operation.name === "reshape-feature" ||
    operation.name === "split-feature" ||
    operation.name === "merge-features" ||
    operation.name === "add-building-parts"
  ) {
    return operation.params.feature.objectid;
  }
  return operation.name in REVERTS && "objectid" in operation.params
    ? operation.params.objectid
    : undefined;
}

function applyTree(trees: Map<string, TreeOperation>, operation: DomainOperation) {
  const objectid = treeTarget(operation);
  if (objectid === undefined) return;
  const kind = REVERTS[operation.name];
  if (kind === undefined) trees.set(objectid, operation as TreeOperation);
  else if (trees.get(objectid)?.name === kind) trees.delete(objectid);
}

/** The objectids of the pieces a split creates; none for anything else. */
export const piecesOf = (operation: TreeOperation | undefined): string[] =>
  operation?.name === "split-feature"
    ? operation.params.pieces.map((p) => p.objectid)
    : operation?.name === "add-building-parts"
      ? buildingPartCreations(operation.params).flatMap(featureObjectids)
      : [];

function inputProblem(value: unknown, depth: number): string | undefined {
  if (depth > MAX_DEPTH) return "Values are nested too deeply.";
  if (!isRecord(value)) return "Each value must be an object.";
  if (typeof value.type !== "string" || !QUALIFIED.test(value.type)) {
    return "Each value needs a qualified data type such as core:Code.";
  }
  const v = value.value;
  if (v !== undefined && !["string", "number", "boolean"].includes(typeof v)) {
    return "A value must be text, a number or true/false.";
  }
  const { qualifiers, children } = value;
  if (
    qualifiers !== undefined &&
    (!isRecord(qualifiers) || !Object.values(qualifiers).every((q) => typeof q === "string"))
  ) {
    return "Qualifiers must map names to text.";
  }
  if (children === undefined) return undefined;
  if (!Array.isArray(children)) return "children must be a list.";
  for (const child of children as unknown[]) {
    if (!isRecord(child) || typeof child.name !== "string" || !QUALIFIED.test(child.name)) {
      return "Each nested value needs a qualified name.";
    }
    const problem = inputProblem(child, depth + 1);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export type { NamedPropertyInput, PropertyInput };

/**
 * The features an operation names, as its parameters do: the features it edits, creates,
 * reshapes, splits into, merges, ends or replaces, by objectid, each once.
 */
export function namedFeatures(operation: Pick<Operation, "params">): string[] {
  const { params } = operation;
  const objectidOf = (value: unknown) =>
    typeof value === "object" && value !== null && "objectid" in value
      ? [String(value.objectid)]
      : [];
  const strings = (value: unknown) =>
    Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  const named = [
    ...(typeof params.objectid === "string" ? [params.objectid] : []),
    ...strings(params.objectids),
    ...objectidOf(params.feature),
    ...(Array.isArray(params.pieces) ? params.pieces.flatMap(objectidOf) : []),
    ...strings(params.merged),
    ...(typeof params.newObjectid === "string" ? [params.newObjectid] : []),
  ];
  return [...new Set(named)];
}
