/**
 * The features a merge ends (ADR-0018): their uncommitted copies are removed, so their
 * originals are terminated with the rest of the commit, once they are found to sit beside the
 * continuing feature (same class, same parent, or both top-level).
 */
import type { CreationError } from "./create.ts";
import type { Queryable } from "./queryable.ts";
import { removeCopies } from "./reshape.ts";

/** A merge: the continuing feature's copy and the copies of the features ending in it. */
export interface MergeTarget {
  readonly objectid: string;
  readonly copyId: string;
  readonly mergedCopyIds: readonly string[];
}

/** Remove the merged copies; the FEATURE ids removed, or why they cannot be merged. */
export async function endMerged(
  tx: Queryable,
  targets: readonly MergeTarget[],
): Promise<
  | { readonly ok: true; readonly removed: readonly string[] }
  | { readonly ok: false; readonly error: CreationError }
> {
  const removed: string[] = [];
  for (const { objectid, copyId, mergedCopyIds } of targets) {
    const { rows } = await tx.query<{ id: string; objectclass_id: number; parent: string | null }>(
      `select f.id::text, f.objectclass_id,
              (select p.feature_id::text from citydb.property p
                where p.val_feature_id = f.id and p.val_relation_type = 1) as parent
         from citydb.feature f where f.id = any($1::bigint[])`,
      [[copyId, ...mergedCopyIds]],
    );
    const own = rows.find((r) => r.id === copyId);
    const apart = rows.some(
      (r) => r.objectclass_id !== own?.objectclass_id || r.parent !== own?.parent,
    );
    if (own === undefined || apart) {
      const message = "Merge only features of one class, parts of the same building or none.";
      return { ok: false, error: { code: "invalid-creation", objectid, message } };
    }
    removed.push(...(await removeCopies(tx, mergedCopyIds)));
  }
  return { ok: true, removed };
}
