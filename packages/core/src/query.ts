/**
 * Which current features to find: by identifier, class, attribute and area together (roadmap
 * R1). The editor's Find panel, the bulk edit selection and MCP `find` share it.
 */
import type { Registry } from "@epsq/schema";
import { err, ok, type Result } from "./result.ts";

/** How an attribute is compared; `<`…`>=` compare numbers. */
export const CONDITION_OPS = [
  "=",
  "!=",
  "<",
  "<=",
  ">",
  ">=",
  "contains",
  "present",
  "missing",
] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];

const NUMERIC: readonly ConditionOp[] = ["<", "<=", ">", ">="];
const VALUELESS: readonly ConditionOp[] = ["present", "missing"];

export interface AttributeCondition {
  /**
   * A qualified property name (`bldg:function`, or a generic attribute such as
   * `gen:Gemeindeschluessel`), or a property and one of its parts (`con:height/con:value`).
   */
  readonly property: string;
  /**
   * `!=` keeps features that have the property with another value; `missing` those without
   * it; `contains` compares text, case ignored.
   */
  readonly op: ConditionOp;
  /** Compared as text, or as a number by `<`…`>=`; none for `present` and `missing`. */
  readonly value?: string;
}

/** What is measured from a feature's geometry rather than read from its attributes. */
export const MEASURES = ["volume"] as const;
export type Measure = (typeof MEASURES)[number];

/**
 * A condition on a measure: `volume` is the cubic metres its solids and those of its parts
 * enclose, the highest LoD of each; features without a solid have none and never match.
 */
export interface MeasureCondition {
  readonly measure: Measure;
  readonly op: "<" | "<=" | ">" | ">=";
  readonly value: number;
}

/** A plan area in the database CRS: a box, or a ring of at least three points. */
export type PlanArea =
  | { readonly bbox: readonly [number, number, number, number] }
  | { readonly ring: readonly (readonly [number, number])[] };

/** Every criterion given must hold. */
export interface FeatureQuery {
  /** A registered class with its subclasses; without one, top-level features of every class. */
  readonly className?: string;
  /** A whole objectid or identifier, or part of a name, case ignored in the name. */
  readonly text?: string;
  readonly where?: readonly AttributeCondition[];
  readonly measures?: readonly MeasureCondition[];
  /** Features whose envelope meets this area. */
  readonly area?: PlanArea;
}

const QUALIFIED = /^[^:\s/]+:[^:\s/]+$/;
const MAX_CONDITIONS = 10;
const MAX_RING = 1000;

/** Checks a query from outside (HTTP, MCP); the error says what to fix. */
export function parseFeatureQuery(
  input: unknown,
  registry: Registry,
): Result<FeatureQuery, string> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return err("A query is an object.");
  }
  const q = input as Record<string, unknown>;
  const query: { -readonly [K in keyof FeatureQuery]: FeatureQuery[K] } = {};

  if (q.className !== undefined) {
    if (typeof q.className !== "string" || !registry.classes.has(q.className)) {
      return err("className must be a registered class name, e.g. bldg:Building.");
    }
    query.className = q.className;
  }
  if (q.text !== undefined) {
    if (typeof q.text !== "string") return err("text must be a string.");
    if (q.text.trim() !== "") query.text = q.text.trim();
  }
  if (q.where !== undefined) {
    if (!Array.isArray(q.where) || q.where.length > MAX_CONDITIONS) {
      return err(`where must be a list of at most ${MAX_CONDITIONS} conditions.`);
    }
    const where: AttributeCondition[] = [];
    for (const c of q.where) {
      const parsed = parseCondition(c);
      if (!parsed.ok) return parsed;
      where.push(parsed.value);
    }
    if (where.length > 0) query.where = where;
  }
  if (q.measures !== undefined) {
    if (!Array.isArray(q.measures) || q.measures.length > MAX_CONDITIONS) {
      return err(`measures must be a list of at most ${MAX_CONDITIONS} conditions.`);
    }
    const measures: MeasureCondition[] = [];
    for (const m of q.measures) {
      const parsed = parseMeasure(m);
      if (!parsed.ok) return parsed;
      measures.push(parsed.value);
    }
    if (measures.length > 0) query.measures = measures;
  }
  if (q.area !== undefined) {
    const area = parseArea(q.area);
    if (!area.ok) return area;
    query.area = area.value;
  }
  return ok(query);
}

function parseCondition(input: unknown): Result<AttributeCondition, string> {
  const c = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const parts = typeof c.property === "string" ? c.property.split("/") : [];
  if (parts.length < 1 || parts.length > 2 || !parts.every((p) => QUALIFIED.test(p))) {
    return err(
      "A condition's property is a qualified name, or two joined by / (con:height/con:value).",
    );
  }
  const op = c.op as ConditionOp;
  if (!CONDITION_OPS.includes(op)) return err(`op must be one of ${CONDITION_OPS.join(" ")}.`);
  const property = c.property as string;
  if (VALUELESS.includes(op)) return ok({ property, op });
  if (typeof c.value !== "string" || c.value === "") {
    return err(`${property} ${op} needs a value.`);
  }
  if (NUMERIC.includes(op) && !Number.isFinite(Number(c.value))) {
    return err(`${property} ${op} compares numbers: ${c.value} is not one.`);
  }
  return ok({ property, op, value: c.value });
}

function parseMeasure(input: unknown): Result<MeasureCondition, string> {
  const m = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const measure = m.measure as Measure;
  if (!MEASURES.includes(measure)) return err(`measure must be one of ${MEASURES.join(" ")}.`);
  const op = m.op as MeasureCondition["op"];
  if (!NUMERIC.includes(op)) return err(`A measure compares with ${NUMERIC.join(" ")}.`);
  const value = typeof m.value === "string" ? Number(m.value) : m.value;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return err(`${measure} ${op} needs a number.`);
  }
  return ok({ measure, op, value });
}

function parseArea(input: unknown): Result<PlanArea, string> {
  const a = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (Array.isArray(a.bbox) && a.bbox.length === 4 && a.bbox.every(finite)) {
    const [minX, minY, maxX, maxY] = a.bbox as [number, number, number, number];
    if (minX < maxX && minY < maxY) return ok({ bbox: [minX, minY, maxX, maxY] });
  }
  if (Array.isArray(a.ring)) {
    const ring = a.ring;
    const valid =
      ring.length >= 3 &&
      ring.length <= MAX_RING &&
      ring.every((p) => Array.isArray(p) && p.length === 2 && p.every(finite));
    if (valid) return ok({ ring: ring as [number, number][] });
  }
  return err(
    `area is { bbox: [minX, minY, maxX, maxY] } or { ring: [[x, y], …] } with 3 to ${MAX_RING} points, in the database CRS.`,
  );
}
