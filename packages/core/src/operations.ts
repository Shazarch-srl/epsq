/**
 * Domain operations: the only way the model changes (ADR-0004). Each is recorded in the
 * change set's journal by name and JSON parameters, so they are parsed back from JSON here.
 */
import type { NamedPropertyInput, PropertyInput } from "@groma/schema";
import type { Operation } from "./change-set.ts";
import { err, ok, type Result } from "./result.ts";

/** Replace every value of one property on a set of features. Empty `values` removes it. */
export interface SetPropertyParams {
  readonly objectids: readonly string[];
  /** Qualified property name, e.g. `bldg:function`. */
  readonly property: string;
  readonly values: readonly PropertyInput[];
}

export type DomainOperation = {
  readonly name: "set-property";
  readonly params: SetPropertyParams;
};

export type OperationError =
  | { readonly code: "unknown-operation"; readonly name: string }
  | { readonly code: "invalid-params"; readonly message: string };

/** Most features one operation may touch; bulk edits larger than this are split. */
export const MAX_OBJECTIDS = 10_000;
const MAX_VALUES = 100;
const MAX_DEPTH = 4;
const QUALIFIED = /^[A-Za-z][\w-]*:[A-Za-z_][\w.-]*$/;

/** Check an operation's shape. Whether it fits the schema is the validator's job. */
export function parseOperation(
  name: string,
  params: unknown,
): Result<DomainOperation, OperationError> {
  if (name !== "set-property") return err({ code: "unknown-operation", name });
  const invalid = (message: string) => err({ code: "invalid-params" as const, message });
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
  if (typeof property !== "string" || !QUALIFIED.test(property)) {
    return invalid("property must be a qualified name such as bldg:function.");
  }
  if (!Array.isArray(values) || values.length > MAX_VALUES) {
    return invalid(`values must be a list of at most ${MAX_VALUES} values.`);
  }
  const problem = values.map((v) => inputProblem(v, 0)).find((p) => p !== undefined);
  if (problem !== undefined) return invalid(problem);
  return ok({
    name,
    params: { objectids, property, values: values as PropertyInput[] },
  });
}

/**
 * The value each edited property ends up with, per feature: later operations win.
 * Operations come from a journal, so they were parsed when appended.
 */
export function collectEdits(
  operations: readonly Pick<Operation, "name" | "params">[],
): Map<string, Map<string, readonly PropertyInput[]>> {
  const edits = new Map<string, Map<string, readonly PropertyInput[]>>();
  for (const operation of operations) {
    const parsed = parseOperation(operation.name, operation.params);
    if (!parsed.ok) throw new Error(`Journal holds an invalid operation: ${operation.name}`);
    const { objectids, property, values } = parsed.value.params;
    for (const objectid of objectids) {
      const byProperty = edits.get(objectid) ?? new Map<string, readonly PropertyInput[]>();
      byProperty.set(property, values);
      edits.set(objectid, byProperty);
    }
  }
  return edits;
}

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
