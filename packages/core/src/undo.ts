/**
 * Undo in an append-only journal (docs/ux/revision-plan.md, decision 2): undoing an operation
 * appends the operations that bring the change set back to how it was before it; redoing
 * appends the original again. Nothing is ever taken out of the journal.
 */

import type { Operation } from "./change-set.ts";
import type { CreateFeatureParams } from "./creation.ts";
import {
  collectCreations,
  collectEdits,
  collectReshapes,
  type DomainOperation,
  type PropertyInput,
  parseOperation,
} from "./operations.ts";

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
  const edits = collectEdits(before);
  const creations = collectCreations(before);
  const reshapes = collectReshapes(before);
  switch (operation.name) {
    case "set-property":
    case "revert-property": {
      const { objectids, property } = operation.params;
      // Features that had the same draft value go back together: one operation per value.
      const groups = new Map<string, { values?: readonly PropertyInput[]; objectids: string[] }>();
      for (const objectid of objectids) {
        const values = edits.get(objectid)?.get(property);
        const key = values === undefined ? "" : JSON.stringify(values);
        const group = groups.get(key) ?? {
          ...(values === undefined ? {} : { values }),
          objectids: [],
        };
        group.objectids.push(objectid);
        groups.set(key, group);
      }
      return [...groups.values()].map(
        (group): DomainOperation =>
          group.values === undefined
            ? { name: "revert-property", params: { objectids: group.objectids, property } }
            : {
                name: "set-property",
                params: { objectids: group.objectids, property, values: group.values },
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
      const restored = [...(edits.get(objectid) ?? new Map<string, readonly PropertyInput[]>())];
      return [
        { name: "create-feature", params: earlier },
        ...restored.map(
          ([property, values]): DomainOperation => ({
            name: "set-property",
            params: { objectids: [objectid], property, values },
          }),
        ),
      ];
    }
    case "reshape-feature": {
      const { objectid } = operation.params.feature;
      const earlier = reshapes.has(objectid) ? lastReshape(before, objectid) : undefined;
      return earlier === undefined
        ? [{ name: "revert-reshape", params: { objectid } }]
        : [{ name: "reshape-feature", params: earlier }];
    }
    case "revert-reshape": {
      const { objectid } = operation.params;
      const earlier = reshapes.has(objectid) ? lastReshape(before, objectid) : undefined;
      return earlier === undefined ? [] : [{ name: "reshape-feature", params: earlier }];
    }
  }
}
