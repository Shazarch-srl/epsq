/**
 * The query arguments the tools that read features share (`find`, `aggregate`): what a model
 * sends, read into the `FeatureQuery` the editor's Find panel uses.
 */
import {
  CONDITION_OPS,
  type FeatureQuery,
  MAX_QUERY_OBJECTIDS,
  MEASURES,
  parseFeatureQuery,
  type Result,
} from "@epsq/core";
import type { Registry } from "@epsq/schema";
import { resolveClass } from "./tool.ts";

/** JSON schema of the query arguments, to spread into a tool's `properties`. */
export const QUERY_PROPERTIES = {
  class: { type: "string", description: "Class name, qualified or local, with its subclasses." },
  text: { type: "string", description: "A whole objectid or identifier, or part of a name." },
  objectids: {
    type: "array",
    items: { type: "string" },
    maxItems: MAX_QUERY_OBJECTIDS,
    description: "These features, by objectid.",
  },
  where: {
    type: "array",
    description: "Conditions that must all hold.",
    items: {
      type: "object",
      properties: {
        property: {
          type: "string",
          description: "Qualified property name, or property/part (con:height/con:value).",
        },
        op: { type: "string", enum: [...CONDITION_OPS] },
        value: { type: "string", description: "Not given for present and missing." },
      },
      required: ["property", "op"],
      additionalProperties: false,
    },
  },
  measures: {
    type: "array",
    description: "Conditions on what is measured from the geometry; all must hold.",
    items: {
      type: "object",
      properties: {
        measure: { type: "string", enum: [...MEASURES] },
        op: { type: "string", enum: ["<", "<=", ">", ">="] },
        value: { type: "number", description: "Cubic metres for volume." },
      },
      required: ["measure", "op", "value"],
      additionalProperties: false,
    },
  },
  bbox: {
    type: "array",
    items: { type: "number" },
    minItems: 4,
    maxItems: 4,
    description: "[minX, minY, maxX, maxY] in the database CRS.",
  },
} as const;

/** What the query arguments mean, for a tool's description. */
export const QUERY_HELP =
  "A query keeps the current features matching every criterion given: a class (e.g. " +
  "bldg:Building or Building, with its subclasses; top-level features of every class without " +
  "one), text (a whole objectid or identifier, or part of a name), objectids (these features, " +
  `at most ${MAX_QUERY_OBJECTIDS}, parts too), attribute conditions (e.g. ` +
  '{"property": "bldg:function", "op": "=", "value": "31001_1010"}, or ' +
  '{"property": "con:height/con:value", "op": ">", "value": "20"} for a part of a property, ' +
  "or op missing for features without it), measures taken from the geometry " +
  '(e.g. {"measure": "volume", "op": ">", "value": 1000} in cubic metres, which features ' +
  "without a solid never meet), and a box in the database CRS.";

/**
 * Arguments without the empty values models often fill optional ones with ("", null): those
 * are not criteria.
 */
export function givenArgs(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(args).filter(([, v]) => v !== "" && v !== null));
}

/** The query the arguments describe, or what to fix. */
export function readQuery(
  args: Record<string, unknown>,
  registry: Registry,
): Result<FeatureQuery, string> {
  const className = args.class === undefined ? undefined : resolveClass(registry, args.class);
  if (args.class !== undefined && className === undefined) {
    return { ok: false, error: `${String(args.class)} is not a registered class.` };
  }
  return parseFeatureQuery(
    {
      ...(className === undefined ? {} : { className }),
      text: args.text,
      objectids: args.objectids,
      where: args.where,
      measures: args.measures,
      ...(args.bbox === undefined ? {} : { area: { bbox: args.bbox } }),
    },
    registry,
  );
}
