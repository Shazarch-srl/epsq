import { createHash } from "node:crypto";
import type { Source } from "@epsq/core";
import type { Actor, ChangeSetView, Editing } from "./editing.ts";
import type { Outcome } from "./transaction.ts";

/** A file's checksum as sources record it: `sha256:` and the hex digest. */
export const checksumOf = (bytes: Uint8Array) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

/**
 * A validated draft change set creating the features of an imported file, which it cites as its
 * source: opened by `actor`, the source registered for `person`. `created` lists its new
 * top-level features.
 */
export async function draftFromFile(
  editing: Editing,
  input: {
    readonly actor: Actor;
    readonly person: string;
    readonly source: Omit<Source, "id">;
    readonly intent: string;
    readonly operations: readonly { readonly name: string; readonly params: unknown }[];
    readonly created: readonly string[];
  },
): Promise<Outcome<ChangeSetView & { readonly created: readonly string[] }>> {
  const { actor } = input;
  const source = await editing.createSource(input.person, input.source);
  if (!source.ok) return source;
  const opened = await editing.create(actor, input.intent);
  if (!opened.ok) return opened;
  const id = opened.value.changeSet.id;
  const linked = await editing.addSource(actor, id, source.value.id);
  if (!linked.ok) return linked;
  const appended = await editing.appendAll(actor, id, input.operations);
  if (!appended.ok) return appended;
  const validated = await editing.validate(actor, id);
  if (!validated.ok) return validated;
  return { ok: true, value: { ...validated.value, created: input.created } };
}
