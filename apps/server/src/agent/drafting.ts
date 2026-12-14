/**
 * What the draft tools share (ADR-0036): who writes (the model, for the person, with the
 * person's words), and which change sets still take changes.
 */
import { err, ok, type Result } from "@epsq/core";
import type { ChangeSetView, Editing, ModelActor } from "../editing.ts";
import { isRecord, text } from "./tool.ts";

/** JSON schema of the arguments that say who writes: the model and the person's request. */
export const WRITER_PROPERTIES = {
  model: {
    type: "object",
    required: ["provider", "id"],
    properties: {
      provider: { type: "string", description: "e.g. anthropic, openai, local" },
      id: { type: "string", description: "The exact model id." },
    },
  },
  instruction: { type: "string", description: "The person's request, word for word." },
};

/** The model writing for `person`, as the ledger records it (ADR-0014), or what is missing. */
export function writerOf(
  args: Readonly<Record<string, unknown>>,
  person: string | undefined,
): Result<ModelActor, string> {
  if (person === undefined) {
    return err("No person is identified for this request, so nothing can be written.");
  }
  const model = isRecord(args.model) ? args.model : {};
  const instruction = text(args.instruction);
  if (text(model.provider) === "" || text(model.id) === "") {
    return err("model needs provider and id.");
  }
  if (instruction === "") return err("instruction is the person's request, word for word.");
  return ok({ person, provider: text(model.provider), model: text(model.id), instruction });
}

/** A change set takes changes while it is open: until it is committed or discarded. */
const OPEN: readonly string[] = ["draft", "validated"];

/** The open draft `id` names, or why it takes no changes. */
export async function openDraft(
  editing: Editing,
  id: string,
): Promise<Result<ChangeSetView, string>> {
  const view = await editing.changeSet(id);
  if (!view.ok) return err(`There is no change set ${id}.`);
  const { status } = view.value.changeSet;
  return OPEN.includes(status)
    ? ok(view.value)
    : err(`Change set ${id} is ${status}: only an open draft takes changes.`);
}

/** Whether a change set is open, for listing drafts. */
export const isOpen = (status: string) => OPEN.includes(status);
