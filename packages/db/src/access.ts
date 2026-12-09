/**
 * What the connecting role may do in this database. An institution's 3DCityDB grants its own
 * roles; EPSq follows them instead of failing on the first write (roadmap R1).
 */
import { type DatabaseCrs, databaseCrs, measureRefusal } from "./crs.ts";
import type { Queryable } from "./queryable.ts";

/** What EPSq may do with this connection. */
export interface Access {
  /** The connecting database role. */
  readonly role: string;
  /** The `epsq` ledger is there and readable: history and change sets can be shown. */
  readonly ledger: boolean;
  /** Features can be edited: the model and the ledger are writable. */
  readonly edit: boolean;
  /** Why editing is off, in words for the person; absent when it is on. */
  readonly reason?: string;
}

/**
 * Privileges editing needs (`commit.ts`, `create.ts`, `ledger.ts`): object, privilege and, for
 * a privilege that may be granted on one column, the column.
 */
const EDIT_PRIVILEGES: readonly (readonly [string, string, string?])[] = [
  ["citydb", "USAGE"],
  ["citydb.feature", "INSERT"],
  // Committing only terminates old versions (ADR-0003).
  ["citydb.feature", "UPDATE", "termination_date"],
  ["citydb.property", "INSERT"],
  ["citydb.geometry_data", "INSERT"],
  ["citydb.appearance", "INSERT"],
  ["citydb.appear_to_surface_data", "INSERT"],
  ["citydb.surface_data_mapping", "INSERT"],
  // Textures laid by a change set (ADR-0025).
  ["citydb.surface_data", "INSERT"],
  ["citydb.tex_image", "INSERT"],
  ...[
    "feature_seq",
    "property_seq",
    "geometry_data_seq",
    "appearance_seq",
    "appear_to_surface_data_seq",
    "surface_data_seq",
    "tex_image_seq",
  ].map((q) => [`citydb.${q}`, "USAGE"] as const),
  // Reading the ledger: also what history needs.
  ["epsq", "USAGE"],
  ["epsq.change_set", "SELECT"],
  // The ledger is written by inserts, plus the status of change sets and findings.
  ...[
    "agent",
    "source",
    "change_set",
    "change_set_source",
    "operation",
    "feature_change",
    "finding",
  ].map((t) => [`epsq.${t}`, "INSERT"] as const),
  ["epsq.change_set", "UPDATE"],
  ["epsq.finding", "UPDATE"],
];

/** What the database says about the connecting role. */
export interface AccessProbe {
  readonly role: string;
  /** The session runs read-only transactions (a replica, or `default_transaction_read_only`). */
  readonly readOnly: boolean;
  /** The database CRS: editing measures shapes in it. */
  readonly crs: DatabaseCrs;
  /** The ledger table exists. */
  readonly ledgerExists: boolean;
  readonly ledgerReadable: boolean;
  /** `object PRIVILEGE` entries the role lacks for editing, e.g. `citydb.feature INSERT`. */
  readonly missing: readonly string[];
}

/** Reads the role's privileges on the model and the ledger. */
export async function probeAccess(db: Queryable): Promise<Access> {
  // Objects are found through the catalog by oid: naming a table in a schema the role may not
  // use, or one that does not exist, would fail the query instead of answering false.
  const { rows } = await db.query<{
    role: string;
    read_only: boolean;
    ledger: boolean;
    ledger_readable: boolean;
    missing: string[];
  }>(
    `with checked as (
       select w.name, w.privilege,
              coalesce(case when strpos(w.name, '.') = 0 then
                (select has_schema_privilege(n.oid, w.privilege)
                   from pg_catalog.pg_namespace n where n.nspname = w.name)
              else
                (select case when c.relkind = 'S' then has_sequence_privilege(c.oid, w.privilege)
                             when w.col is not null then has_column_privilege(c.oid, w.col, w.privilege)
                             else has_table_privilege(c.oid, w.privilege) end
                   from pg_catalog.pg_class c
                   join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = split_part(w.name, '.', 1)
                    and c.relname = split_part(w.name, '.', 2))
              end, false) as granted
         from unnest($1::text[], $2::text[], $3::text[]) as w(name, privilege, col))
     select current_user::text as role,
            current_setting('transaction_read_only') = 'on' as read_only,
            exists (select 1 from pg_catalog.pg_class c
                      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                     where n.nspname = 'epsq' and c.relname = 'change_set') as ledger,
            coalesce(bool_and(granted) filter (where (name, privilege) in
              (('epsq', 'USAGE'), ('epsq.change_set', 'SELECT'))), false) as ledger_readable,
            coalesce(array_agg(name || ' ' || privilege) filter (where not granted), '{}') as missing
       from checked`,
    [
      EDIT_PRIVILEGES.map((p) => p[0]),
      EDIT_PRIVILEGES.map((p) => p[1]),
      EDIT_PRIVILEGES.map((p) => p[2] ?? null),
    ],
  );
  const probe = rows[0];
  if (probe === undefined) throw new Error("the access query returned no row");
  return decideAccess({
    role: probe.role,
    readOnly: probe.read_only,
    crs: await databaseCrs(db),
    ledgerExists: probe.ledger,
    ledgerReadable: probe.ledger_readable,
    missing: probe.missing,
  });
}

/**
 * Editing needs a writable session, a CRS shapes can be measured in, the ledger, and every
 * privilege a commit uses.
 */
export function decideAccess(probe: AccessProbe): Access {
  const ledger = probe.ledgerExists && probe.ledgerReadable;
  const objects = [...new Set(probe.missing.map((m) => m.split(" ")[0]))];
  const reason = probe.readOnly
    ? "the database accepts only read-only transactions"
    : (measureRefusal(probe.crs) ??
      (!probe.ledgerExists
        ? "the database has no EPSq ledger (the epsq schema), where every change is recorded"
        : objects.length > 0
          ? `the database role ${probe.role} may not write ${objects[0]}${
              objects.length > 1 ? ` and ${objects.length - 1} other objects` : ""
            }`
          : undefined));
  return reason === undefined
    ? { role: probe.role, ledger, edit: true }
    : { role: probe.role, ledger, edit: false, reason };
}
