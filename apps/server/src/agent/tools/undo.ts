/**
 * `undo` (docs/architecture/llm-tools.md): a draft taken back to how it was before a step, by
 * appending the operations that compensate the later ones, as the editor's Undo does. The
 * journal keeps every step (docs/architecture/data-reliability.md).
 */
import { undoSteps } from "@epsq/core";
import type { Editing } from "../../editing.ts";
import { openDraft, WRITER_PROPERTIES, writerOf } from "../drafting.ts";
import { fail, ok, summary, type Tool, type ToolDeps, text, wholeNumber } from "../tool.ts";

/** `undo`: an open draft back to how it was before step `from`. Writes the draft only. */
export function undoTool(deps: ToolDeps, editing: Editing): Tool {
  return {
    name: "undo",
    title: "Undo steps of a draft",
    description:
      "Take an open draft back to how it was before step from (a number propose answered or " +
      "drafts lists), undoing that step and every later one. Nothing is erased: the steps " +
      "that undo them are added, as the editor's Undo adds them. The draft is validated " +
      "again and its findings returned.",
    inputSchema: {
      type: "object",
      required: ["model", "instruction", "changeSet", "from"],
      properties: {
        ...WRITER_PROPERTIES,
        changeSet: { type: "string", description: "The open draft's id." },
        from: { type: "integer", minimum: 1, description: "The first step to undo." },
      },
      additionalProperties: false,
    },
    access: "draft",
    async call(args) {
      const writer = writerOf(args, deps.person);
      if (!writer.ok) return fail(writer.error);
      const from = wholeNumber(args.from, 1, Number.MAX_SAFE_INTEGER);
      if (from === undefined) return fail("from is a step's number, 1 or more.");
      const id = text(args.changeSet);
      const open = await openDraft(editing, id);
      if (!open.ok) return fail(open.error);
      const undo = undoSteps(open.value.changeSet.operations, from);
      if (!undo.ok) return fail(undo.error);
      const appended = await editing.appendAll(writer.value, id, undo.value);
      if (!appended.ok) return fail(`Change set ${id}: ${appended.error}`);
      const validated = await editing.validate(writer.value, id);
      if (!validated.ok) return fail(validated.error);
      return ok({ ...summary(validated.value, writer.value.person), undone: { from } });
    },
  };
}
