/**
 * `overview` (docs/architecture/llm-tools.md): the model at a glance, where a conversation
 * about it starts.
 */
import { label } from "@epsq/schema";
import { ok, type Tool, type ToolDeps } from "../tool.ts";

/** `overview`: the CRS, the profile and the features of each top-level class. Read-only. */
export function overviewTool(deps: ToolDeps): Tool {
  const { store } = deps;
  return {
    name: "overview",
    title: "Overview of the model",
    description:
      "Start here. The city model at a glance: its database CRS (coordinates the tools take " +
      "and give, metres), the completeness profile that says what each class must have, how " +
      "many classes and data types the registry has, and how many current features each " +
      "top-level class has. Read-only.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    access: "read",
    async call() {
      const { registry, profile } = store;
      const counts = await store.countByClass();
      return ok({
        crs: {
          srid: store.srid,
          ...(store.measureRefusal === undefined ? {} : { notMeasurable: store.measureRefusal }),
        },
        profile: {
          title: profile.title,
          id: `${profile.id}@${profile.version}`,
          required: profile.required.map((r) => ({ class: r.class, properties: r.properties })),
        },
        registry: { classes: registry.classes.size, types: registry.types.size },
        features: counts.reduce((sum, c) => sum + c.count, 0),
        classes: counts.map((c) => ({
          class: c.className,
          label: label(c.className),
          count: c.count,
          ...(c.ade === undefined ? {} : { ade: c.ade }),
        })),
      });
    },
  };
}
