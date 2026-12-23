/**
 * Versions of a feature, newest first: the FEATURE rows sharing its objectid (ADR-0003)
 * joined with the ledger entries of the change sets that produced them (ADR-0004).
 */
import {
  type ContainedFeature,
  changedProperties,
  collectPropertyEdits,
  type FeatureVersionRecord,
  type ProposedOperation,
  proposersOf,
} from "@epsq/core";
import type { Registry } from "@epsq/schema";
import { getFeature } from "./features.ts";
import type { Queryable } from "./queryable.ts";

/**
 * SQL: the features inside `root` (the version's tree, ADR-0010) that the change set `c` made
 * `kind` in `column`, as JSON; the root itself left out.
 */
const contained = (root: string, kind: "create" | "terminate", column: string) =>
  `(select json_agg(json_build_object('objectid', d.objectid,
                                      'class_name', n.alias || ':' || o.classname)
                    order by o.classname, d.objectid)
      from (with recursive tree (id) as (
              select ${root}
              union all
              select p.val_feature_id from tree t join citydb.property p on p.feature_id = t.id
               where p.val_relation_type = 1 and p.val_feature_id is not null)
            select id from tree) t
      join epsq.feature_change x on x.change_set_id = c.id and x.kind = '${kind}'
                                and x.${column} = t.id
      join citydb.feature d on d.id = t.id
      join citydb.objectclass o on o.id = d.objectclass_id
      join citydb.namespace n on n.id = o.namespace_id
     where t.id <> ${root})`;

const WITH_LEDGER = `select f.id::int, f.creation_date, f.termination_date, f.reason_for_update,
            f.updating_person, c.id::text as change_set_id, c.intent, a.name as committed_by,
            c.committed_at,
            (select json_build_object('intent', ending.intent, 'committedBy', committer.name)
               from epsq.feature_change ended
               join epsq.change_set ending on ending.id = ended.change_set_id
               join epsq.agent committer on committer.id = ending.committed_by
              where ended.objectid = f.objectid and ended.previous_feature_id = f.id
                and ended.kind = 'terminate'
                and ending.status = 'committed') as ended_by,
            (select json_agg(json_build_object('id', s.id, 'kind', s.kind, 'title', s.title,
                                               'captured_at', s.captured_at)
                             order by s.title)
               from epsq.change_set_source cs join epsq.source s on s.id = cs.source_id
              where cs.change_set_id = c.id) as sources,
            (select json_agg(json_build_object('name', o.name, 'params', o.params,
                                               'agent', oa.name, 'kind', oa.kind) order by o.seq)
               from epsq.operation o join epsq.agent oa on oa.id = o.agent_id
              where o.change_set_id = c.id and o.params->'objectids' ? $1) as operations,
            ${contained("f.id", "create", "new_feature_id")} as added,
            ${contained("fc.previous_feature_id", "terminate", "previous_feature_id")} as removed
       from citydb.feature f
       left join epsq.feature_change fc on fc.new_feature_id = f.id
       left join epsq.change_set c on c.id = fc.change_set_id and c.status = 'committed'
       left join epsq.agent a on a.id = c.committed_by
      where f.objectid = $1`;

const WITHOUT_LEDGER = `select f.id::int, f.creation_date, f.termination_date, f.reason_for_update,
            f.updating_person, null as change_set_id, null as intent, null as committed_by,
            null as committed_at, null as ended_by, null as sources, null as operations, null as added,
            null as removed
       from citydb.feature f
      where f.objectid = $1`;

/** Every version of the feature with this objectid, current first. */
export async function featureHistory(
  db: Queryable,
  objectid: string,
  /** Whether the `epsq` ledger can be read; without it, versions carry no change set. */
  ledger = true,
): Promise<FeatureVersionRecord[]> {
  const { rows } = await db.query<{
    id: number;
    creation_date: Date | null;
    termination_date: Date | null;
    reason_for_update: string | null;
    updating_person: string | null;
    change_set_id: string | null;
    intent: string | null;
    committed_by: string | null;
    committed_at: Date | null;
    ended_by: NonNullable<FeatureVersionRecord["endedBy"]> | null;
    sources: { id: string; kind: string; title: string; captured_at: string | null }[] | null;
    operations: OperationRow[] | null;
    added: ContainedRow[] | null;
    removed: ContainedRow[] | null;
  }>(
    `${ledger ? WITH_LEDGER : WITHOUT_LEDGER}
      order by f.termination_date is null desc, f.creation_date desc nulls last, f.id desc`,
    [objectid],
  );
  return rows.map((r) => ({
    id: r.id,
    ...(r.ended_by === null ? {} : { endedBy: r.ended_by }),
    ...(r.creation_date === null ? {} : { creationDate: r.creation_date.toISOString() }),
    ...(r.termination_date === null ? {} : { terminationDate: r.termination_date.toISOString() }),
    ...(r.reason_for_update === null ? {} : { reasonForUpdate: r.reason_for_update }),
    ...(r.updating_person === null ? {} : { updatingPerson: r.updating_person }),
    ...(r.change_set_id === null ||
    r.intent === null ||
    r.committed_by === null ||
    r.committed_at === null
      ? {}
      : {
          changeSet: {
            id: r.change_set_id,
            intent: r.intent,
            committedBy: r.committed_by,
            committedAt: r.committed_at.toISOString(),
            sources: (r.sources ?? []).map(({ captured_at, ...s }) =>
              captured_at === null ? s : { ...s, capturedAt: new Date(captured_at).toISOString() },
            ),
            ...editsOf(r.operations ?? [], objectid),
            proposedBy: proposersOf(r.operations ?? [], r.committed_by),
            added: (r.added ?? []).map(toContained),
            removed: (r.removed ?? []).map(toContained),
          },
        }),
  }));
}

/** The properties the operations end up setting on the feature, and the evidence of each. */
function editsOf(operations: readonly OperationRow[], objectid: string) {
  const edits = [...(collectPropertyEdits(operations).get(objectid) ?? [])];
  return {
    properties: edits.map(([property]) => property),
    evidence: Object.fromEntries(
      edits.flatMap(([property, { evidence }]) =>
        evidence === undefined ? [] : [[property, evidence]],
      ),
    ),
  };
}

interface ContainedRow {
  readonly objectid: string;
  readonly class_name: string;
}

const toContained = (r: ContainedRow): ContainedFeature => ({
  objectid: r.objectid,
  className: r.class_name,
});

interface OperationRow extends ProposedOperation {
  readonly name: string;
  readonly params: Record<string, unknown>;
}

/**
 * The history with what each version changed from the one before it (`history` newest
 * first, as featureHistory returns it), read through the registry as the inspector reads it.
 */
export async function withChanges(
  db: Queryable,
  registry: Registry,
  history: readonly FeatureVersionRecord[],
  defaultCodeLists: Readonly<Record<string, string>> = {},
): Promise<FeatureVersionRecord[]> {
  const properties = new Map<number, Awaited<ReturnType<typeof getFeature>>>();
  // One after another: inside a transaction `db` is a client that runs one query at a time.
  for (const v of history.length > 1 ? history : []) {
    properties.set(v.id, await getFeature(db, registry, v.id, defaultCodeLists));
  }
  return history.map((version, i) => {
    const before = properties.get(history[i + 1]?.id ?? -1);
    const after = properties.get(version.id);
    return before === undefined || after === undefined
      ? version
      : { ...version, changes: changedProperties(before.properties, after.properties) };
  });
}
