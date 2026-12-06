/**
 * The Find panel's filters and the query they make (roadmap R1): pure, so the rules of what
 * is searched are tested without a browser.
 */
import type { AttributeCondition, ConditionOp, FeatureQuery } from "@epsq/core";
import { label } from "@epsq/schema";

/** An attribute with values in the data, as `GET /features/attributes` answers it. */
export interface AttributeInUse {
  readonly property: string;
  readonly features: number;
  readonly numeric: boolean;
  readonly values?: readonly string[];
}

/** `GET /features/attributes`: `sample` when only that many features were read. */
export interface AttributesInUse {
  readonly attributes: readonly AttributeInUse[];
  readonly sample?: number;
}

/** A condition being written: the value may still be missing. */
export interface Draft {
  readonly property: string;
  readonly op: ConditionOp;
  readonly value: string;
}

export interface Filters {
  /** A class with its subclasses; undefined for any top-level feature. */
  readonly className: string | undefined;
  readonly conditions: readonly Draft[];
  /** Only features in the area the 3D view shows. */
  readonly inView: boolean;
}

export const NO_FILTERS: Filters = { className: undefined, conditions: [], inView: false };

/** How each comparison reads in the panel. */
export const OP_LABELS: Readonly<Record<ConditionOp, string>> = {
  "=": "is",
  "!=": "is not",
  contains: "contains",
  "<": "less than",
  "<=": "at most",
  ">": "more than",
  ">=": "at least",
  present: "is set",
  missing: "is missing",
};

/** Comparisons offered for an attribute: numbers compare by size, text by containing. */
export function opsFor(attribute: AttributeInUse | undefined): readonly ConditionOp[] {
  return attribute?.numeric
    ? ["=", "!=", "<", "<=", ">", ">=", "present", "missing"]
    : ["=", "!=", "contains", "present", "missing"];
}

/** A condition's attribute in plain words: `Height › Value` for a part. */
export function attributeLabel(property: string): string {
  return property.split("/").map(label).join(" › ");
}

/** The conditions that are complete, as the server takes them. */
function complete(drafts: readonly Draft[]): AttributeCondition[] {
  return drafts.flatMap((d): AttributeCondition[] => {
    if (d.property === "") return [];
    if (d.op === "present" || d.op === "missing") return [{ property: d.property, op: d.op }];
    const value = d.value.trim();
    return value === "" ? [] : [{ property: d.property, op: d.op, value }];
  });
}

/** How many filters narrow the search, for the Filters button. */
export function activeFilters(filters: Filters): number {
  return (
    (filters.className === undefined ? 0 : 1) +
    complete(filters.conditions).length +
    (filters.inView ? 1 : 0)
  );
}

/**
 * The query for the text and filters, or undefined when nothing narrows the search (the
 * model tree shows then). `view` is the box the 3D view shows, in the database CRS; while it
 * is unknown an "in view" search waits.
 */
export function findQuery(
  text: string,
  filters: Filters,
  view: readonly [number, number, number, number] | undefined,
): FeatureQuery | undefined {
  const where = complete(filters.conditions);
  const trimmed = text.trim();
  if (trimmed === "" && activeFilters(filters) === 0) return undefined;
  if (filters.inView && view === undefined) return undefined;
  return {
    ...(filters.className === undefined ? {} : { className: filters.className }),
    ...(trimmed === "" ? {} : { text: trimmed }),
    ...(where.length === 0 ? {} : { where }),
    ...(filters.inView && view !== undefined ? { area: { bbox: view } } : {}),
  };
}
