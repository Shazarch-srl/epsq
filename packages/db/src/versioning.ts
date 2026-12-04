/** What the Versioning export needs from 3DCityDB and the ledger (`@gromatica/core` versioning). */
import type { FeatureVersionRow, VersioningCommit } from "@gromatica/core";
import type { Queryable } from "./queryable.ts";

/** Every version of every top-level feature, and every committed change set in commit order. */
export async function versioningHistory(
  db: Queryable,
): Promise<{ rows: FeatureVersionRow[]; commits: VersioningCommit[] }> {
  const features = await db.query<{
    id: string;
    objectid: string;
    creation_date: Date;
    termination_date: Date | null;
  }>(
    `select f.id::text, f.objectid, f.creation_date, f.termination_date
       from citydb.feature f join citydb.objectclass o on o.id = f.objectclass_id
      where o.is_toplevel = 1 and f.objectid is not null and f.creation_date is not null`,
  );
  const changeSets = await db.query<{
    id: string;
    intent: string;
    committed_at: Date;
    changes: { previous: number | null; next: number | null }[];
  }>(
    `select c.id::text, c.intent, c.committed_at,
            (select coalesce(json_agg(json_build_object('previous', fc.previous_feature_id,
                      'next', fc.new_feature_id)), '[]')
               from groma.feature_change fc where fc.change_set_id = c.id) as changes
       from groma.change_set c
      where c.status = 'committed'
      order by c.committed_at`,
  );
  return {
    rows: features.rows.map((f) => ({
      id: Number(f.id),
      objectid: f.objectid,
      creationDate: f.creation_date.toISOString(),
      ...(f.termination_date === null ? {} : { terminationDate: f.termination_date.toISOString() }),
    })),
    commits: changeSets.rows.map((c) => ({
      id: c.id,
      intent: c.intent,
      committedAt: c.committed_at.toISOString(),
      changes: c.changes.map((change) => ({
        ...(change.previous === null ? {} : { previous: Number(change.previous) }),
        ...(change.next === null ? {} : { next: Number(change.next) }),
      })),
    })),
  };
}
