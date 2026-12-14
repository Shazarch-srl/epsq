/**
 * The read-only MCP tools: `find` and `explain` (docs/architecture/llm-tools.md).
 */
import {
  CONDITION_OPS,
  MAX_OBJECTIDS,
  MEASURES,
  type PropertyValue,
  parseFeatureQuery,
} from "@epsq/core";
import { label, propertyViews } from "@epsq/schema";
import { fail, type McpDeps, ok, resolveClass, type Tool } from "./mcp-tool.ts";
import { shapeOf } from "./reshaping.ts";

/** How many objectids `find` lists; the total is always given. */
const LISTED = 100;

/** `find`: current features by class, text, conditions, measures and box. Read-only. */
export function findTool(deps: McpDeps): Tool {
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
    readOnly: true,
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

/** `explain`: a feature, its history or a class, in registry terms. Read-only. */
export function explainTool(deps: McpDeps): Tool {
  const { store, editing } = deps;
  const { registry } = store;
  return {
    name: "explain",
    title: "Explain a feature or a class",
    description:
      "With objectid: the feature's current properties, its shape when it is a part or a " +
      "building (footprint corners in the database CRS, the ground elevation and the eaves and " +
      "ridge heights above it), and its " +
      "history (each version's change " +
      "set intent, who committed it and from which sources). With name: what a class is, its " +
      "superclass and the properties it may have. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        objectid: { type: "string", description: "A feature's objectid." },
        name: { type: "string", description: "A class name, qualified or local." },
      },
      additionalProperties: false,
    },
    readOnly: true,
    async call(args) {
      if (typeof args.objectid === "string" && args.objectid !== "") {
        if (editing === undefined) return fail("Feature history is not available on this server.");
        const history = await editing.history(args.objectid);
        if (!history.ok) return fail(`There is no feature ${args.objectid}.`);
        const current = history.value.find((v) => v.terminationDate === undefined);
        const detail = current === undefined ? undefined : await store.getFeature(current.id);
        // A part's or building's footprint, so a model can place a cut or tell what touches.
        const shape = current === undefined ? undefined : shapeOf(await store.surfaces(current.id));
        return ok({
          objectid: args.objectid,
          ...(detail === undefined
            ? { terminated: true }
            : {
                class: detail.className,
                label: label(detail.className),
                properties: detail.properties.map(compact),
                ...(shape === undefined ? {} : { shape }),
              }),
          history: history.value.map((v) => ({
            from: v.creationDate,
            ...(v.terminationDate === undefined ? {} : { until: v.terminationDate }),
            ...(v.changeSet === undefined
              ? { origin: "the data EPSq started with" }
              : {
                  intent: v.changeSet.intent,
                  committedBy: v.changeSet.committedBy,
                  sources: v.changeSet.sources.map((s) => `${s.title} (${s.kind})`),
                  changed: v.changeSet.properties,
                }),
          })),
        });
      }
      const className = resolveClass(registry, args.name);
      if (className === undefined) return fail("Give an objectid, or a registered class as name.");
      const def = registry.classes.get(className);
      return ok({
        class: className,
        label: label(className),
        description: def?.description,
        superclass: def?.superclass,
        abstract: def?.isAbstract,
        properties: (propertyViews(registry, className) ?? []).map((p) => ({
          name: p.name,
          label: label(p.name),
          ...(p.description === undefined ? {} : { description: p.description }),
        })),
      });
    },
  };
}

type Compact = {
  name: string;
  value?: string | number;
  definition?: string;
  feature?: string;
  class?: string;
  children?: Compact[];
};

/**
 * A property value without ids and schema help, to keep answers small; a contained or related
 * feature by its objectid and class, so a model can tell a roof from a wall.
 */
function compact(p: PropertyValue): Compact {
  const feature = p.reference?.kind === "feature" ? p.reference.feature : undefined;
  return {
    name: p.name,
    ...(p.value === undefined ? {} : { value: p.value }),
    ...(p.definition === undefined ? {} : { definition: p.definition }),
    ...(feature === undefined ? {} : { feature: feature.objectid, class: feature.className }),
    ...(p.children.length === 0 ? {} : { children: p.children.map(compact) }),
  };
}
