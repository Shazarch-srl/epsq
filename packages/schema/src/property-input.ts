/**
 * Turns a property value as a person enters it into the PROPERTY row(s) 3DCityDB stores, using
 * only the registry: each data type names its value column and its qualifier columns.
 * The same function checks input (validation) and builds rows (commit), so they cannot drift.
 */
import { label } from "./labels.ts";
import { effectiveType, isSubtype, type PropertyDef, type Registry } from "./registry.ts";

/** A value for one property, shaped by its data type. */
export interface PropertyInput {
  /** Qualified data type, e.g. `core:Code`. */
  readonly type: string;
  readonly value?: string | number | boolean;
  /** Qualifier values by name, e.g. `{ codeSpace: "…" }` or `{ uom: "m" }`. */
  readonly qualifiers?: Readonly<Record<string, string>>;
  /** Nested properties of a complex type, e.g. the `con:value` of a `con:Height`. */
  readonly children?: readonly NamedPropertyInput[];
}

export interface NamedPropertyInput extends PropertyInput {
  /** Qualified property name, e.g. `con:value`. */
  readonly name: string;
}

/** One PROPERTY row to insert, with its nested rows. */
export interface PropertyRowInput {
  readonly namespace: string;
  readonly name: string;
  readonly type: string;
  /** `val_*` column → value. */
  readonly columns: Readonly<Record<string, string | number>>;
  /** The objectid of the feature a `relates` reference points to; the writer resolves its row. */
  readonly reference?: string;
  readonly children: readonly PropertyRowInput[];
}

export type InputProblemCode =
  | "unknown-type"
  | "wrong-type"
  | "abstract-type"
  | "not-editable"
  | "missing-value"
  | "unexpected-value"
  | "invalid-value"
  | "unknown-qualifier"
  | "unknown-child";

export interface InputProblem {
  readonly code: InputProblemCode;
  /** Where in the input, e.g. `con:height/con:value`. */
  readonly path: string;
  readonly message: string;
}

/**
 * Value types the editor writes. Arrays are not written; a `relates` reference to another
 * feature is written as its objectid, by the tools that make it (a group's members).
 */
const EDITABLE_VALUE_TYPES = new Set(["string", "integer", "double", "boolean", "timestamp"]);

/**
 * Whether values of `def` can be entered as property inputs: as a value of its own, as parts
 * (a complex type such as `con:Height`), or not at all (geometry, references, FEATURE columns).
 */
export function editableAs(registry: Registry, def: PropertyDef): "value" | "parts" | undefined {
  if (def.type === undefined || def.column !== undefined || def.target !== undefined) {
    return undefined;
  }
  const type = effectiveType(registry, def.type);
  if (type === undefined || type.isAbstract || type.join !== undefined) return undefined;
  // A type holding a reference (a group member and its role) is edited by its own tool.
  if (type.properties.some((p) => p.target !== undefined)) return undefined;
  if (type.valueColumn !== undefined) {
    return type.valueType !== undefined && EDITABLE_VALUE_TYPES.has(type.valueType)
      ? "value"
      : undefined;
  }
  return type.properties.some(isPart) ? "parts" : undefined;
}

/**
 * Rows for one value of `def` (a property declared by a class or a data type).
 * Returns every problem found; rows are meaningful only when there are none.
 */
export function toPropertyRows(
  registry: Registry,
  def: PropertyDef,
  input: PropertyInput,
): { readonly rows: PropertyRowInput; readonly problems: readonly InputProblem[] } {
  const problems: InputProblem[] = [];
  const rows = build(registry, def, input, `${def.namespace}:${def.name}`, problems);
  return { rows, problems };
}

function build(
  registry: Registry,
  def: PropertyDef,
  input: PropertyInput,
  path: string,
  problems: InputProblem[],
): PropertyRowInput {
  const problem = (code: InputProblemCode, message: string) =>
    problems.push({ code, path, message });
  const empty = { namespace: def.namespace, name: def.name, type: input.type, columns: {} };

  const relates = def.target !== undefined && def.relationType === "relates";
  if (
    def.type === undefined ||
    def.column !== undefined ||
    (def.target !== undefined && !relates)
  ) {
    problem("not-editable", "This property is not stored as a value and cannot be set here.");
    return { ...empty, children: [] };
  }
  const type = effectiveType(registry, input.type);
  if (type === undefined) {
    problem("unknown-type", `${label(input.type)} is not a registered data type.`);
    return { ...empty, children: [] };
  }
  if (!isSubtype(registry, input.type, def.type)) {
    problem(
      "wrong-type",
      `Expected ${label(def.type).toLowerCase()}, got ${label(input.type).toLowerCase()}.`,
    );
    return { ...empty, children: [] };
  }
  if (type.isAbstract)
    problem("abstract-type", `${label(input.type)} is abstract: choose one of its kinds.`);
  if (type.join !== undefined) {
    if (!relates || type.join.table !== "feature") {
      problem("not-editable", "References are not edited as values.");
    } else if (typeof input.value !== "string" || input.value.trim() === "") {
      problem("missing-value", "A reference names the objectid of a feature.");
    } else {
      // 3DCityDB marks a reference that is not containment with val_relation_type 0.
      return { ...empty, columns: { val_relation_type: 0 }, reference: input.value, children: [] };
    }
    return { ...empty, children: [] };
  }

  const columns: Record<string, string | number> = {};
  if (type.valueColumn !== undefined) {
    if (type.valueType === undefined || !EDITABLE_VALUE_TYPES.has(type.valueType)) {
      problem(
        "not-editable",
        `Values of type ${label(input.type).toLowerCase()} cannot be edited yet.`,
      );
    } else if (input.value === undefined || input.value === "") {
      problem("missing-value", "A value is required.");
    } else {
      const stored = storedValue(type.valueType, input.value);
      if (stored === undefined) {
        problem(
          "invalid-value",
          `${JSON.stringify(input.value)} is not a valid ${type.valueType}.`,
        );
      } else {
        columns[type.valueColumn] = stored;
      }
    }
  } else if (input.value !== undefined) {
    problem(
      "unexpected-value",
      `${label(input.type)} has no value of its own; set its parts instead.`,
    );
  }

  for (const [name, value] of Object.entries(input.qualifiers ?? {})) {
    const qualifier = type.properties.find((p) => p.name === name && p.column !== undefined);
    if (qualifier?.column === undefined || qualifier.column === type.valueColumn) {
      problem("unknown-qualifier", `${label(input.type)} has no ${label(name).toLowerCase()}.`);
      continue;
    }
    const stored = storedValue(qualifier.type ?? "string", value);
    if (stored === undefined)
      problem("invalid-value", `${label(name)} ${JSON.stringify(value)} is invalid.`);
    else columns[qualifier.column] = stored;
  }

  const children = (input.children ?? []).flatMap((child) => {
    const childDef = type.properties.find(
      (p) => `${p.namespace}:${p.name}` === child.name && isPart(p),
    );
    if (childDef === undefined) {
      problems.push({
        code: "unknown-child",
        path: `${path}/${child.name}`,
        message: `${label(input.type)} has no part ${label(child.name).toLowerCase()}.`,
      });
      return [];
    }
    const rows = build(registry, childDef, child, `${path}/${child.name}`, problems);
    if (childDef.inline === undefined) return [rows];
    // Kept in this row, as 3DCityDB's mapping and citydb-tool have it.
    Object.assign(columns, rows.columns);
    return [];
  });
  if (type.valueProperty !== undefined) {
    const main = type.properties.find((p) => p.name === type.valueProperty);
    const mainName = main === undefined ? type.valueProperty : `${main.namespace}:${main.name}`;
    if (!(input.children ?? []).some((c) => c.name === mainName)) {
      problems.push({
        code: "missing-value",
        path: `${path}/${mainName}`,
        message: `${label(input.type)} needs its ${label(mainName).toLowerCase()}.`,
      });
    }
  }

  return { namespace: def.namespace, name: def.name, type: input.type, columns, children };
}

/** The objectids an input refers to through feature references (a group's members). */
export function referencesIn(registry: Registry, input: PropertyInput): string[] {
  const own =
    effectiveType(registry, input.type)?.join?.table === "feature" &&
    typeof input.value === "string"
      ? [input.value]
      : [];
  return [...own, ...(input.children ?? []).flatMap((c) => referencesIn(registry, c))];
}

/** A nested property with its own data type; inline qualifier columns are not parts. */
const isPart = (p: PropertyDef) => p.type !== undefined && p.column === undefined;

/** The value as the column stores it, or undefined if it does not fit the JSON type. */
function storedValue(valueType: string, value: string | number | boolean) {
  switch (valueType) {
    case "string":
      return typeof value === "string" ? value : undefined;
    case "integer":
      return typeof value === "number" && Number.isSafeInteger(value) ? value : undefined;
    case "double":
      return typeof value === "number" && Number.isFinite(value) ? value : undefined;
    case "boolean":
      // 3DCityDB stores core:Boolean in val_int.
      return typeof value === "boolean" ? (value ? 1 : 0) : undefined;
    case "timestamp":
      return typeof value === "string" && ISO_DATE.test(value) && !Number.isNaN(Date.parse(value))
        ? value
        : undefined;
    default:
      return undefined;
  }
}

/** ISO 8601 date or date-time, as CityGML (xs:date / xs:dateTime) writes them. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;
