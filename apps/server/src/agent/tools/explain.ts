/**
 * `explain` (docs/architecture/llm-tools.md): a feature's properties, shape and history, or a
 * class and its properties, in registry terms.
 */
import type { PropertyValue } from "@epsq/core";
import { label, propertyViews } from "@epsq/schema";
import { shapeOf } from "../reshaping.ts";
import { fail, ok, resolveClass, type Tool, type ToolDeps } from "../tool.ts";

/** `explain`: a feature, its history or a class, in registry terms. Read-only. */
export function explainTool(deps: ToolDeps): Tool {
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
    access: "read",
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
