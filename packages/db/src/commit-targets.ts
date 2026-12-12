import type { CommitError } from "./commit.ts";
import type { Queryable } from "./queryable.ts";

/** A current feature row an edit applies to. */
interface Target {
  readonly id: string;
  readonly objectid: string;
  readonly class_name: string;
}

/** The current row of each objectid, with its class; an error when one has none or several. */
export async function currentRows(
  tx: Queryable,
  objectids: readonly string[],
): Promise<
  | { readonly ok: true; readonly targets: Target[] }
  | { readonly ok: false; readonly error: CommitError }
> {
  const { rows: targets } = await tx.query<Target>(
    `select f.id::text, f.objectid, n.alias || ':' || o.classname as class_name
       from citydb.feature f
       join citydb.objectclass o on o.id = f.objectclass_id
       join citydb.namespace n on n.id = o.namespace_id
      where f.objectid = any($1) and f.termination_date is null`,
    [objectids],
  );
  const found = Map.groupBy(targets, (t) => t.objectid);
  const missing = objectids.filter((id) => !found.has(id));
  if (missing.length > 0) return { ok: false, error: { code: "not-current", objectids: missing } };
  const ambiguous = objectids.filter((id) => (found.get(id)?.length ?? 0) > 1);
  if (ambiguous.length > 0)
    return { ok: false, error: { code: "ambiguous", objectids: ambiguous } };

  return { ok: true, targets };
}

/**
 * The top-level features containing `targets`, and those of the current features that refer
 * to them, locked for update; undefined when one changed meanwhile.
 */
export async function lockedRoots(
  tx: Queryable,
  targets: readonly Target[],
): Promise<string[] | undefined> {
  const rootIds = await rootsOf(
    tx,
    targets.map((t) => t.id),
  );
  // A current feature that relates to a copied one (a group to its members) gets a new version
  // too, its reference moved to the copy: every reference in the current model stays on a
  // current row, which is all other tools such as citydb-tool follow (ADR-0019).
  for (let added = rootIds; added.length > 0; ) {
    const { rows: referring } = await tx.query<{ id: string }>(
      `with recursive tree (id) as (
         select unnest($1::bigint[])
         union
         select p.val_feature_id
           from tree t
           join citydb.property p on p.feature_id = t.id and p.val_relation_type = 1
           join citydb.feature c on c.id = p.val_feature_id and c.termination_date is null)
       select distinct r.feature_id::text as id
         from citydb.property r
         join tree t on t.id = r.val_feature_id
         join citydb.feature f on f.id = r.feature_id and f.termination_date is null
        where r.val_relation_type = 0`,
      [added],
    );
    const known = new Set(rootIds);
    added = (
      await rootsOf(
        tx,
        referring.map((r) => r.id),
      )
    ).filter((id) => !known.has(id));
    rootIds.push(...added);
  }
  const { rows: locked } = await tx.query<{ id: string }>(
    `select id::text from citydb.feature
      where id = any($1::bigint[]) and termination_date is null
      order by id for update`,
    [rootIds],
  );
  return locked.length === rootIds.length ? rootIds : undefined;
}

/** The current top-level features that contain these rows, or are them. */
async function rootsOf(tx: Queryable, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const { rows } = await tx.query<{ id: string }>(
    `with recursive up (id, toplevel) as (
       select f.id, o.is_toplevel = 1
         from citydb.feature f join citydb.objectclass o on o.id = f.objectclass_id
        where f.id = any($1::bigint[])
       union
       select parent.id, o.is_toplevel = 1
         from up
         join citydb.property p on p.val_feature_id = up.id and p.val_relation_type = 1
         join citydb.feature parent on parent.id = p.feature_id and parent.termination_date is null
         join citydb.objectclass o on o.id = parent.objectclass_id
        where not up.toplevel)
     select distinct id::text from up where toplevel`,
    [ids],
  );
  return rows.map((r) => r.id);
}
