/**
 * Committing a change set (ADR-0003, ADR-0010): what its operations collect to, written as new
 * versions by @epsq/db, and why the commit is refused when it is.
 */
import {
  type ChangeSet,
  collectBuildingParts,
  collectClassChanges,
  collectCreations,
  collectEdits,
  collectMerges,
  collectRemovals,
  collectReshapes,
  collectSplits,
  collectTextures,
  commit,
} from "@epsq/core";
import { type FeatureVersion, findOrCreatePerson, type Queryable, writeCommit } from "@epsq/db";
import type { Registry } from "@epsq/schema";
import type { Outcome } from "./transaction.ts";

/** What a commit wrote: new versions, created features and features ended without one. */
export interface Committed {
  readonly versions: readonly FeatureVersion[];
  readonly created: readonly { readonly objectid: string; readonly id: number }[];
  readonly terminated: readonly string[];
}

/** Commit `changeSet` for `person`: its operations written, or why they may not be. */
export async function commitDraft(
  tx: Queryable,
  deps: { readonly registry: Registry; readonly now: () => Date },
  changeSet: ChangeSet,
  person: string,
): Promise<Outcome<Committed>> {
  const { registry, now } = deps;
  const committer = await findOrCreatePerson(tx, person);
  const allowed = commit(changeSet, committer, now());
  if (!allowed.ok) return commitRefused(allowed.error.code);
  const edits = collectEdits(changeSet.operations);
  const creations = [...collectCreations(changeSet.operations).values()];
  const extensions = collectBuildingParts(changeSet.operations);
  const reshapes = [...collectReshapes(changeSet.operations)].flatMap(([id, feature]) =>
    extensions.has(id) ? [] : [feature],
  );
  const splits = [...collectSplits(changeSet.operations).values()];
  const merges = [...collectMerges(changeSet.operations).values()];
  const textures = collectTextures(changeSet.operations);
  const removals = [...collectRemovals(changeSet.operations).values()];
  const classChanges = [...collectClassChanges(changeSet.operations).values()];
  if (
    edits.size === 0 &&
    creations.length === 0 &&
    extensions.size === 0 &&
    reshapes.length === 0 &&
    splits.length === 0 &&
    merges.length === 0 &&
    textures.length === 0 &&
    classChanges.length === 0 &&
    removals.length === 0
  ) {
    return commitRefused("no-operations");
  }
  const written = await writeCommit(tx, registry, {
    changeSetId: changeSet.id,
    intent: changeSet.intent,
    committer: { id: committer.id, name: committer.name },
    edits,
    creations,
    buildingParts: [...extensions.values()],
    reshapes,
    splits,
    merges,
    textures,
    classChanges,
    removals,
    now: now(),
  });
  if (!written.ok) {
    const e = written.error;
    if (
      e.code === "invalid-edit" ||
      e.code === "invalid-creation" ||
      e.code === "invalid-texture"
    ) {
      return {
        ok: false,
        status: 422,
        error: e.code === "invalid-edit" ? "An edit no longer fits the schema." : e.message,
        details: e,
      };
    }
    if (e.code === "removal-blocked") {
      return { ok: false, status: 409, error: e.message, details: e };
    }
    if (e.code === "objectid-taken") {
      return {
        ok: false,
        status: 409,
        error: "A new feature's identifier is already used by a current feature.",
        details: e,
      };
    }
    return {
      ok: false,
      status: 409,
      error: "Some features changed since this change set was validated. Validate it again.",
      details: e,
    };
  }
  const { versions, created, terminated } = written;
  return { ok: true, value: { versions, created, terminated } };
}

function commitRefused(code: string): Outcome<never> {
  const messages: Record<string, string> = {
    "not-validated": "Validate the change set before committing it.",
    "no-operations": "This change set changes nothing yet.",
    "no-sources": "Add at least one source before committing.",
    "committer-not-person": "Only a person can commit.",
  };
  return {
    ok: false,
    status: 409,
    error: messages[code] ?? "This change set cannot be committed.",
  };
}
