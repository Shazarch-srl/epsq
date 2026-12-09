/**
 * The class change of a construction (ADR-0028): what a version holds, as the check in
 * @epsq/core reads it, and the change written on the commit's copy of its tree.
 */
import { type ChangeClassParams, type ClassChangeSource, classChangeRefusal } from "@epsq/core";
import type { Registry } from "@epsq/schema";
import type { CreatedFeature, CreationError } from "./create.ts";
import type { Queryable } from "./queryable.ts";

/** A current version as a class change reads it; undefined when it is not current. */
export async function classChangeSource(
  db: Queryable,
  version: number | string,
): Promise<ClassChangeSource | undefined> {
  const { rows: roots } = await db.query<{ objectid: string; class_name: string }>(
    `select f.objectid, n.alias || ':' || o.classname as class_name
       from citydb.feature f
       join citydb.objectclass o on o.id = f.objectclass_id
       join citydb.namespace n on n.id = o.namespace_id
      where f.id = $1 and f.termination_date is null`,
    [version],
  );
  const root = roots[0];
  if (root === undefined) return undefined;
  const { rows } = await db.query<{ property: string; contained: boolean; count: number }>(
    `select n.alias || ':' || p.name as property, p.val_relation_type = 1 as contained,
            count(*)::int as count
       from citydb.property p join citydb.namespace n on n.id = p.namespace_id
      where p.feature_id = $1 and p.parent_id is null
      group by 1, 2`,
    [version],
  );
  return {
    objectid: root.objectid,
    className: root.class_name,
    properties: rows.filter((r) => !r.contained).map((r) => r.property),
    contains: rows.filter((r) => r.contained).map(({ property, count }) => ({ property, count })),
  };
}

/**
 * Give each construction's copy in the commit (its `fmap` row) its new class and objectid,
 * and take from it the properties its new class lacks: the copy is written in this
 * transaction, so this changes no committed row. The old version ends without a successor.
 * Answers the features that take the old ones' places, or why one cannot.
 */
export async function changeClasses(
  tx: Queryable,
  registry: Registry,
  changes: readonly ChangeClassParams[],
): Promise<
  | { readonly ok: true; readonly created: CreatedFeature[] }
  | { readonly ok: false; readonly error: CreationError | { readonly code: "changed-meanwhile" } }
> {
  const created: CreatedFeature[] = [];
  for (const change of changes) {
    const { objectid, baseVersion, className, newObjectid } = change;
    const { rows: copies } = await tx.query<{ id: string }>(
      "update fmap set dropped = true where old_id = $1 returning new_id::text as id",
      [baseVersion],
    );
    const copyId = copies[0]?.id;
    if (copyId === undefined) return { ok: false, error: { code: "changed-meanwhile" } };
    const source = await classChangeSource(tx, baseVersion);
    if (source === undefined) throw new Error(`Locked version ${baseVersion} is not current`);
    const refusal = classChangeRefusal(registry, source, change);
    if (refusal !== undefined) return invalid(objectid, refusal);
    const taken = await tx.query(
      "select 1 from citydb.feature where objectid = $1 and termination_date is null",
      [newObjectid],
    );
    if (taken.rows.length > 0) {
      return { ok: false, error: { code: "objectid-taken", objectids: [newObjectid] } };
    }
    await tx.query(
      `update citydb.feature f set objectid = $2, objectclass_id = o.id
         from citydb.objectclass o join citydb.namespace n on n.id = o.namespace_id
        where f.id = $1 and n.alias || ':' || o.classname = $3`,
      [copyId, newObjectid, className],
    );
    // A dropped property goes with what it nests; geometry rows take their textures along.
    await tx.query(
      `with recursive gone (id, geometry) as (
         select p.id, p.val_geometry_id
           from citydb.property p join citydb.namespace n on n.id = p.namespace_id
          where p.feature_id = $1 and p.parent_id is null and n.alias || ':' || p.name = any($2)
         union
         select c.id, c.val_geometry_id from citydb.property c join gone on c.parent_id = gone.id),
       deleted as (delete from citydb.property where id in (select id from gone))
       delete from citydb.geometry_data where id in (select geometry from gone)`,
      [copyId, change.dropped],
    );
    created.push({ objectid: newObjectid, id: copyId, className });
  }
  return { ok: true, created };
}

const invalid = (objectid: string, message: string) => ({
  ok: false as const,
  error: { code: "invalid-creation" as const, objectid, message },
});
