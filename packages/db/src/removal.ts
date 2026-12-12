import { err, ok, type RemoveFeatureParams, type Result } from "@epsq/core";
import type { Queryable } from "./queryable.ts";

interface RemovalRow {
  readonly id: string;
  readonly objectid: string | null;
}

/** A target and the current rows that would end with it, or why it cannot be removed. */
export async function removalTree(
  tx: Queryable,
  { objectid, baseVersion }: RemoveFeatureParams,
): Promise<Result<RemovalRow[], string>> {
  const { rows } = await tx.query<RemovalRow>(
    `with recursive tree (id, objectid) as (
       select f.id, f.objectid
         from citydb.feature f join citydb.objectclass o on o.id = f.objectclass_id
        where f.id = $1 and f.objectid = $2 and f.termination_date is null and o.is_toplevel = 1
          and not exists (
            select 1 from citydb.property p join citydb.feature owner on owner.id = p.feature_id
             where p.val_feature_id = f.id and p.val_relation_type = 1
               and owner.termination_date is null)
       union
       select child.id, child.objectid
         from tree t join citydb.property p on p.feature_id = t.id and p.val_relation_type = 1
         join citydb.feature child on child.id = p.val_feature_id and child.termination_date is null)
     select id::text, objectid from tree`,
    [baseVersion, objectid],
  );
  return rows.length === 0
    ? err(`Select the current version of a top-level feature to remove ${objectid}.`)
    : ok(rows);
}

/**
 * Stage tree terminations in the commit map, after checking references in the model that will
 * survive the commit: new property rows count, superseded versions and removed owners do not.
 */
export async function stageRemovals(
  tx: Queryable,
  ids: readonly string[],
): Promise<string | undefined> {
  if (ids.length === 0) return undefined;
  const overlap = await tx.query(
    "select 1 from pg_temp.fmap where old_id = any($1::bigint[]) limit 1",
    [ids],
  );
  if (overlap.rows.length > 0) {
    return "A feature being removed also belongs to a tree being edited. Undo that edit first.";
  }
  const { rows } = await tx.query<{ owner: string; target: string }>(
    `select coalesce(owner.objectid, owner.id::text) as owner, coalesce(target.objectid, target.id::text) as target
       from citydb.property p
       join citydb.feature owner on owner.id = p.feature_id and owner.termination_date is null
       join citydb.feature target on target.id = p.val_feature_id
      where target.id = any($1::bigint[])
        and owner.id <> all($1::bigint[])
        and not exists (select 1 from pg_temp.fmap m where m.old_id = owner.id)
      order by owner.objectid, target.objectid
      limit 1`,
    [ids],
  );
  const reference = rows[0];
  if (reference !== undefined) {
    return `${reference.owner} still refers to ${reference.target}. Remove that reference before committing.`;
  }
  await tx.query(
    `insert into pg_temp.fmap (old_id, new_id, dropped)
     select id, null, true from unnest($1::bigint[]) as t(id)`,
    [ids],
  );
  return undefined;
}

/** Keep other EPSq commits from adding references while a removal checks its final state. */
export async function lockRemovalWindow(tx: Queryable, removals: readonly RemoveFeatureParams[]) {
  // Ordinary commits share this lock and still run concurrently with each other.
  const lock = removals.length === 0 ? "pg_advisory_xact_lock_shared" : "pg_advisory_xact_lock";
  await tx.query(`select ${lock}(17021, 1)`);
}
