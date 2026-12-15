/**
 * Undo in an append-only journal (docs/architecture/data-reliability.md): undoing an operation
 * appends the operations that bring the change set back to how it was before it; redoing
 * appends the original again. Nothing is ever taken out of the journal.
 */

import type { Operation } from "./change-set.ts";
import { collectClassChanges } from "./class-change.ts";
import { type CreateFeatureParams, featureObjectids } from "./creation.ts";
import {
  collectCreations,
  collectPropertyEdits,
  collectTrees,
  type DomainOperation,
  type PropertyEdit,
  parseOperation,
  piecesOf,
  treeTarget,
} from "./operations.ts";
import { collectRemovals } from "./removal.ts";
import { err, ok, type Result } from "./result.ts";
import { collectTextures } from "./texture.ts";

type Journal = readonly Pick<Operation, "name" | "params">[];

/** The last `create-feature` of a feature, with how it was made; undefined if none. */
export const lastCreation = (journal: Journal, objectid: string) =>
  lastTree(journal, "create-feature", objectid);

/** The last `reshape-feature` of a feature, with how it was made; undefined if none. */
export const lastReshape = (journal: Journal, objectid: string) =>
  lastTree(journal, "reshape-feature", objectid);

function lastTree(
  journal: Journal,
  name: "create-feature" | "reshape-feature",
  objectid: string,
): CreateFeatureParams | undefined {
  let last: CreateFeatureParams | undefined;
  for (const operation of journal) {
    const parsed = parseOperation(operation.name, operation.params);
    if (parsed.ok && parsed.value.name === name) {
      if (parsed.value.params.feature.objectid === objectid) last = parsed.value.params;
    }
  }
  return last;
}

/**
 * The operations that undo `operation` when appended after it, given the journal as it was
 * before `operation` was appended. Empty when `operation` changed nothing.
 */
export function compensation(before: Journal, operation: DomainOperation): DomainOperation[] {
  const edits = collectPropertyEdits(before);
  const creations = collectCreations(before);
  switch (operation.name) {
    case "set-property":
    case "revert-property": {
      const { objectids, property } = operation.params;
      // Features that had the same draft value, on the same evidence, go back together.
      const groups = new Map<string, { edit?: PropertyEdit; objectids: string[] }>();
      for (const objectid of objectids) {
        const edit = edits.get(objectid)?.get(property);
        const key = edit === undefined ? "" : JSON.stringify([edit.values, edit.evidence]);
        const group = groups.get(key) ?? { ...(edit === undefined ? {} : { edit }), objectids: [] };
        group.objectids.push(objectid);
        groups.set(key, group);
      }
      return [...groups.values()].map(
        (group): DomainOperation =>
          group.edit === undefined
            ? { name: "revert-property", params: { objectids: group.objectids, property } }
            : {
                name: "set-property",
                params: { objectids: group.objectids, property, ...group.edit },
              },
      );
    }
    case "create-feature": {
      const { objectid } = operation.params.feature;
      const earlier = creations.has(objectid) ? lastCreation(before, objectid) : undefined;
      return earlier === undefined
        ? [{ name: "revert-creation", params: { objectid } }]
        : [{ name: "create-feature", params: earlier }];
    }
    case "revert-creation": {
      const { objectid } = operation.params;
      const earlier = creations.has(objectid) ? lastCreation(before, objectid) : undefined;
      if (earlier === undefined) return [];
      // Removing a creation dropped its edits too: they come back with it.
      const restored = featureObjectids(earlier.feature).flatMap((id) =>
        [...(edits.get(id) ?? new Map<string, PropertyEdit>())].map(([property, edit]) => ({
          id,
          property,
          edit,
        })),
      );
      return [
        { name: "create-feature", params: earlier },
        ...restored.map(
          ({ id, property, edit }): DomainOperation => ({
            name: "set-property",
            params: { objectids: [id], property, ...edit },
          }),
        ),
      ];
    }
    case "texture-surface":
    case "revert-texture": {
      const { objectid, theme } = operation.params;
      const earlier = collectTextures(before).find(
        (t) => t.objectid === objectid && t.theme === theme,
      );
      return [
        earlier === undefined
          ? { name: "revert-texture", params: { objectid, theme } }
          : { name: "texture-surface", params: earlier },
      ];
    }
    case "remove-feature":
    case "revert-removal": {
      const { objectid } = operation.params;
      const earlier = collectRemovals(before).get(objectid);
      if (earlier !== undefined) return [{ name: "remove-feature", params: earlier }];
      return operation.name === "remove-feature"
        ? [{ name: "revert-removal", params: { objectid } }]
        : [];
    }
    case "change-feature-class":
    case "revert-class-change": {
      const { objectid } = operation.params;
      const earlier = collectClassChanges(before).get(objectid);
      if (earlier !== undefined) return [{ name: "change-feature-class", params: earlier }];
      return operation.name === "change-feature-class"
        ? [{ name: "revert-class-change", params: { objectid } }]
        : [];
    }
    default: {
      // A reshape, split or merge, or a revert of one: the feature's earlier tree comes back.
      const objectid = treeTarget(operation) as string;
      const earlier = collectTrees(before).get(objectid);
      const appended = {
        name: operation.name,
        params: operation.params as unknown as Readonly<Record<string, unknown>>,
      };
      const later = collectTrees([...before, appended]).get(objectid);
      // Parsing wraps each operation anew; its parameters are the journal's own.
      if (later?.params === earlier?.params) return [];
      if (earlier === undefined) {
        const name = later?.name ?? operation.name;
        const revert =
          name === "reshape-feature"
            ? "revert-reshape"
            : name === "split-feature"
              ? "revert-split"
              : name === "merge-features"
                ? "revert-merge"
                : "revert-building-parts";
        return [{ name: revert, params: { objectid } }];
      }
      // A split's pieces lose their edits with it (`collectEdits`): they come back too.
      return [
        earlier,
        ...piecesOf(earlier).flatMap((piece) =>
          [...(edits.get(piece) ?? [])].map(
            ([property, edit]): DomainOperation => ({
              name: "set-property",
              params: { objectids: [piece], property, ...edit },
            }),
          ),
        ),
      ];
    }
  }
}

/**
 * The operations that take a change set back to how it was before step `from` (an
 * operation's `seq`), to append after its last: each later step's compensation, the last
 * step's first. Each compensation restores what was there before its step, so they add up.
 * An error says why there is nothing to undo.
 */
export function undoSteps(
  journal: readonly Pick<Operation, "seq" | "name" | "params">[],
  from: number,
): Result<DomainOperation[], string> {
  const first = journal.findIndex((o) => o.seq >= from);
  if (first === -1) {
    return err(`There is no step ${from}: the change set has ${journal.length} steps.`);
  }
  const undo: DomainOperation[] = [];
  for (const [k, step] of [...journal.slice(first).entries()].reverse()) {
    const parsed = parseOperation(step.name, step.params);
    if (!parsed.ok) return err(`Step ${step.seq} (${step.name}) cannot be undone.`);
    undo.push(...compensation(journal.slice(0, first + k), parsed.value));
  }
  return undo.length === 0 ? err(`Steps from ${from} on changed nothing to undo.`) : ok(undo);
}
