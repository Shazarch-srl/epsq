/**
 * What a change set's review compares (roadmap R4): for each feature it changes, the values
 * of the properties it sets as they were when it was opened and, if another commit changed
 * the feature since, as they are now; and who proposed its operations besides its author.
 */
import {
  type ChangeSet,
  type ChangeSetComparison,
  collectCreations,
  collectEdits,
  collectMerges,
  collectReshapes,
  collectSplits,
  type EditedFeature,
  featureObjectids,
  type PropertyValue,
  type ProposedOperation,
  proposersOf,
  sameValues,
} from "@epsq/core";
import type { Registry } from "@epsq/schema";
import { getFeature } from "./features.ts";
import { featureHistory } from "./history.ts";
import type { Queryable } from "./queryable.ts";

/** The comparison for `changeSet`'s review; features it creates have nothing to compare. */
export async function compareChangeSet(
  db: Queryable,
  registry: Registry,
  changeSet: ChangeSet,
  defaultCodeLists: Readonly<Record<string, string>> = {},
): Promise<ChangeSetComparison> {
  const { operations } = changeSet;
  const created = new Set(
    [
      ...collectCreations(operations).values(),
      ...[...collectSplits(operations).values()].flatMap((s) => s.pieces),
    ].flatMap(featureObjectids),
  );
  const edits = collectEdits(operations);
  const objectids = [
    ...new Set([
      ...edits.keys(),
      ...collectReshapes(operations).keys(),
      ...collectSplits(operations).keys(),
      ...collectMerges(operations).keys(),
    ]),
  ].filter((objectid) => !created.has(objectid));

  const opened = Date.parse(changeSet.createdAt);
  const features: EditedFeature[] = [];
  // One after another: inside a transaction `db` is a client that runs one query at a time.
  for (const objectid of objectids) {
    const history = await featureHistory(db, objectid);
    const current = history.find((v) => v.terminationDate === undefined);
    const then = history.find(
      (v) =>
        (v.creationDate === undefined || Date.parse(v.creationDate) <= opened) &&
        (v.terminationDate === undefined || Date.parse(v.terminationDate) > opened),
    );
    const read = async (id: number | undefined) =>
      id === undefined
        ? []
        : ((await getFeature(db, registry, id, defaultCodeLists))?.properties ?? []);
    const before = await read(then?.id);
    const since = current !== undefined && current.id !== then?.id ? current : undefined;
    const now = since === undefined ? before : await read(since.id);
    const values = (list: readonly PropertyValue[], property: string) =>
      list.filter((v) => v.name === property);
    features.push({
      objectid,
      ...(then === undefined ? {} : { opened: then.id }),
      ...(since === undefined ? {} : { since }),
      properties: [...(edits.get(objectid)?.keys() ?? [])].map((property) => {
        const was = values(before, property);
        const is = values(now, property);
        return sameValues(was, is) ? { property, opened: was } : { property, opened: was, now: is };
      }),
    });
  }

  const proposed = await db.query<ProposedOperation & { author: string }>(
    `select o.params, a.name as agent, a.kind, au.name as author
       from epsq.operation o join epsq.agent a on a.id = o.agent_id
       join epsq.change_set c on c.id = o.change_set_id
       join epsq.agent au on au.id = c.author_id
      where o.change_set_id = $1 order by o.seq`,
    [changeSet.id],
  );
  const author = proposed.rows[0]?.author ?? "";
  return { features, proposedBy: proposersOf(proposed.rows, author) };
}
