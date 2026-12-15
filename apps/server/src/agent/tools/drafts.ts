/**
 * `drafts` (docs/architecture/llm-tools.md): the change sets still open, and what one of them
 * holds step by step, so a model can continue a draft or take back its own steps.
 */
import { namedFeatures } from "@epsq/core";
import type { Editing } from "../../editing.ts";
import { isOpen } from "../drafting.ts";
import { fail, ok, summary, type Tool, type ToolDeps, text } from "../tool.ts";

/** The most open drafts listed, newest first, and features named per step. */
const LISTED = 20;
const NAMED = 10;

/** `drafts`: open change sets, or one draft's steps, sources and findings. Read-only. */
export function draftsTool(deps: ToolDeps, editing: Editing): Tool {
  return {
    name: "drafts",
    title: "Read drafts",
    description:
      `Without changeSet: the change sets still open (up to ${LISTED}, newest first), with ` +
      "their intent, author and number of steps. With changeSet: that draft's status, " +
      "sources, each step (its number, operation and the features it names) and the " +
      "findings of its validation. propose adds to an open draft with changeSet; undo takes " +
      "back its steps from a number on. Read-only.",
    inputSchema: {
      type: "object",
      properties: { changeSet: { type: "string", description: "A change set's id." } },
      additionalProperties: false,
    },
    access: "read",
    async call(args) {
      const id = text(args.changeSet);
      if (id === "") {
        const listed = await editing.changeSets();
        if (!listed.ok) return fail(listed.error);
        const open = listed.value.filter((c) => isOpen(c.status));
        return ok({
          drafts: open.slice(0, LISTED).map((c) => ({
            id: c.id,
            intent: c.intent,
            status: c.status,
            author: c.authorName,
            createdAt: c.createdAt,
            steps: c.operationCount,
          })),
          ...(open.length > LISTED ? { more: true } : {}),
        });
      }
      const view = await editing.changeSet(id);
      if (!view.ok) return fail(`There is no change set ${id}.`);
      const { changeSet } = view.value;
      return ok({
        ...summary(view.value, deps.person),
        sources: changeSet.sourceIds,
        steps: changeSet.operations.map((o) => {
          const features = namedFeatures(o);
          return {
            step: o.seq,
            operation: o.name,
            features: features.slice(0, NAMED),
            ...(features.length > NAMED ? { more: features.length - NAMED } : {}),
            ...(typeof o.params.property === "string" ? { property: o.params.property } : {}),
          };
        }),
      });
    },
  };
}
