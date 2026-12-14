/**
 * `find` (docs/architecture/llm-tools.md): current features by class, text, attribute
 * conditions, measures and area, as the editor's Find panel reads them.
 */
import { CONDITION_OPS, MAX_OBJECTIDS, MEASURES, parseFeatureQuery } from "@epsq/core";
import { label } from "@epsq/schema";
import { fail, ok, resolveClass, type Tool, type ToolDeps } from "../tool.ts";

/** How many objectids `find` lists; the total is always given. */
const LISTED = 100;

/** `find`: current features by class, text, conditions, measures and box. Read-only. */
export function findTool(deps: ToolDeps): Tool {
  const { store } = deps;
  const { registry } = store;
  return {
    name: "find",
    title: "Find features",
    description:
      "Without arguments: how many current features each class has. Otherwise the current " +
      "features matching every criterion given: a class (e.g. bldg:Building or Building, with " +
      "its subclasses), text (a whole objectid or identifier, or part of a name), attribute " +
      "conditions (e.g. " +
      '{"property": "bldg:function", "op": "=", "value": "31001_1010"}, or ' +
      '{"property": "con:height/con:value", "op": ">", "value": "20"} for a part of a ' +
      "property, or op missing for features without it), measures taken from the geometry " +
      '(e.g. {"measure": "volume", "op": ">", "value": 1000} in cubic metres, which features ' +
      "without a solid never meet), and a box in the database CRS. " +
      `Answers the query as read, the total (with more: true past ${MAX_OBJECTIDS.toLocaleString("en")}) and up to ${LISTED} features. Read-only.`,
    inputSchema: {
      type: "object",
      properties: {
        class: { type: "string", description: "Class name, qualified or local." },
        text: { type: "string", description: "A whole objectid or identifier, or part of a name." },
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
      },
      additionalProperties: false,
    },
    access: "read",
    async call(given) {
      // Models often fill optional arguments with "" or null: those are not criteria.
      const args = Object.fromEntries(
        Object.entries(given).filter(([, v]) => v !== "" && v !== null),
      );
      if (Object.keys(args).length === 0) {
        const counts = await store.countByClass();
        return ok({ classes: counts.map((c) => ({ ...c, label: label(c.className) })) });
      }
      const className = args.class === undefined ? undefined : resolveClass(registry, args.class);
      if (args.class !== undefined && className === undefined) {
        return fail(`${String(args.class)} is not a registered class.`);
      }
      const parsed = parseFeatureQuery(
        {
          ...(className === undefined ? {} : { className }),
          text: args.text,
          where: args.where,
          measures: args.measures,
          ...(args.bbox === undefined ? {} : { area: { bbox: args.bbox } }),
        },
        registry,
      );
      if (!parsed.ok) return fail(parsed.error);
      const found = await store.findFeatures(parsed.value, { limit: LISTED, offset: 0 });
      return ok({
        ...(className === undefined ? {} : { class: className, label: label(className) }),
        // The query as read: the editor selects what it finds with the same query.
        query: parsed.value,
        total: found.total,
        ...(found.more === undefined ? {} : { more: true }),
        features: found.features.map((f) => ({
          objectid: f.objectid,
          class: f.className,
          ...(f.name === undefined ? {} : { name: f.name }),
        })),
      });
    },
  };
}
