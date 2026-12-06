/**
 * Versions of a feature, newest first: the FEATURE rows sharing its objectid (ADR-0003)
 * joined with the ledger entries of the change sets that produced them (ADR-0004).
 */
import { collectEdits, type FeatureVersionRecord } from "@epsq/core";
import type { Queryable } from "./queryable.ts";

const WITH_LEDGER = `select f.id::int, f.creation_date, f.termination_date, f.reason_for_update,
            f.updating_person, c.id::text as change_set_id, c.intent, a.name as committed_by,
            c.committed_at,
            (select json_agg(json_build_object('id', s.id, 'kind', s.kind, 'title', s.title)
                             order by s.title)
               from groma.change_set_source cs join groma.source s on s.id = cs.source_id
              where cs.change_set_id = c.id) as sources,
            (select json_agg(json_build_object('name', o.name, 'params', o.params) order by o.seq)
               from groma.operation o
              where o.change_set_id = c.id and o.params->'objectids' ? $1) as operations
       from citydb.feature f
       left join groma.feature_change fc on fc.new_feature_id = f.id
       left join groma.change_set c on c.id = fc.change_set_id and c.status = 'committed'
       left join groma.agent a on a.id = c.committed_by
      where f.objectid = $1`;

const WITHOUT_LEDGER = `select f.id::int, f.creation_date, f.termination_date, f.reason_for_update,
            f.updating_person, null as change_set_id, null as intent, null as committed_by,
            null as committed_at, null as sources, null as operations
       from citydb.feature f
      where f.objectid = $1`;

/** Every version of the feature with this objectid, current first. */
export async function featureHistory(
  db: Queryable,
  objectid: string,
  /** Whether the `groma` ledger can be read; without it, versions carry no change set. */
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
    sources: { id: string; kind: string; title: string }[] | null;
    operations: { name: string; params: Record<string, unknown> }[] | null;
  }>(
    `${ledger ? WITH_LEDGER : WITHOUT_LEDGER}
      order by f.termination_date is null desc, f.creation_date desc nulls last, f.id desc`,
    [objectid],
  );
  return rows.map((r) => ({
    id: r.id,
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
            sources: r.sources ?? [],
            properties: [
              ...(collectEdits(r.operations ?? [])
                .get(objectid)
                ?.keys() ?? []),
            ],
          },
        }),
  }));
}
