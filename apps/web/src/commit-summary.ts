import {
  collectClassChanges,
  collectCreations,
  collectEdits,
  collectMerges,
  collectRemovals,
  collectReshapes,
  collectSplits,
  collectTextures,
  featureObjectids,
} from "@epsq/core";

/** What a commit would write, in words: "3 features as new versions and 1 new feature". */
export function committing(operations: Parameters<typeof collectEdits>[0]): string {
  const splits = [...collectSplits(operations).values()];
  const merges = [...collectMerges(operations).values()];
  const creations = [...collectCreations(operations).values(), ...splits.flatMap((s) => s.pieces)];
  const createdIds = new Set(creations.flatMap(featureObjectids));
  // A merge's others end in it, and a class change ends its feature: no new version of them.
  const classChanges = [...collectClassChanges(operations).values()];
  const ended = new Set([
    ...merges.flatMap((m) => m.merged),
    ...classChanges.map((c) => c.objectid),
    ...collectRemovals(operations).keys(),
  ]);
  const edited = new Set(
    [
      ...collectEdits(operations).keys(),
      ...collectReshapes(operations).keys(),
      ...collectSplits(operations).keys(),
      ...collectMerges(operations).keys(),
      ...collectTextures(operations).map((t) => t.objectid),
    ].filter((id) => !createdIds.has(id) && !ended.has(id)),
  ).size;
  return [
    edited > 0
      ? `${plural(edited, "feature")} as ${edited === 1 ? "a new version" : "new versions"}`
      : undefined,
    creations.length + classChanges.length > 0
      ? plural(creations.length + classChanges.length, "new feature")
      : undefined,
    ended.size > 0 ? `the end of ${plural(ended.size, "feature")}` : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(" and ");
}

export const plural = (n: number, word: string) =>
  `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
