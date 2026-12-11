/**
 * What a database is, read before EPSq opens it: whether it holds a 3DCityDB EPSq can work on.
 * Read from the catalog, so that a role without rights on a schema, or a schema that is not
 * there, gets an answer instead of an error.
 */
import { err, ok, type Result } from "@epsq/core";
import type { Queryable } from "./queryable.ts";

/** The database's PostGIS and 3DCityDB, as installed. */
export interface DatabaseFacts {
  /** The PostGIS extension's version; absent when it is not installed. */
  readonly postgis?: string;
  /**
   * What the `citydb` schema holds, the only schema EPSq reads the model from: a 3DCityDB 5
   * (its `feature` table), something else (3DCityDB 4 has none), or no such schema.
   */
  readonly citydbSchema: "3dcitydb-5" | "other" | "missing";
  /** The 3DCityDB version, when the role may call `citydb_pkg.citydb_version()`. */
  readonly citydbVersion?: string;
  /** The session is encrypted with TLS. */
  readonly encrypted: boolean;
}

/** Reads the facts that decide whether EPSq can open this database. */
export async function readDatabaseFacts(db: Queryable): Promise<DatabaseFacts> {
  const { rows } = await db.query<{
    postgis: string | null;
    citydb_schema: DatabaseFacts["citydbSchema"];
    version_readable: boolean;
    encrypted: boolean | null;
  }>(
    `select (select extversion from pg_catalog.pg_extension where extname = 'postgis') as postgis,
            case when exists (select 1 from pg_catalog.pg_class c
                                join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                               where n.nspname = 'citydb' and c.relname = 'feature' and c.relkind = 'r')
                   then '3dcitydb-5'
                 when exists (select 1 from pg_catalog.pg_namespace where nspname = 'citydb')
                   then 'other'
                 else 'missing' end as citydb_schema,
            exists (select 1 from pg_catalog.pg_proc p
                      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                     where n.nspname = 'citydb_pkg' and p.proname = 'citydb_version'
                       and p.pronargs = 0 and has_schema_privilege(n.oid, 'USAGE')
                       and has_function_privilege(p.oid, 'EXECUTE')) as version_readable,
            (select ssl from pg_catalog.pg_stat_ssl where pid = pg_backend_pid()) as encrypted`,
  );
  const row = rows[0];
  if (row === undefined) throw new Error("the database facts query returned no row");
  // Called only when the role may: a reader is often granted the citydb schema alone.
  const version = row.version_readable
    ? (await db.query<{ version: string }>("select version from citydb_pkg.citydb_version()"))
        .rows[0]?.version
    : undefined;
  return {
    ...(row.postgis === null ? {} : { postgis: row.postgis }),
    citydbSchema: row.citydb_schema,
    ...(version === undefined ? {} : { citydbVersion: version }),
    encrypted: row.encrypted === true,
  };
}

/**
 * The 3DCityDB version ("5" when the role may not read it) when EPSq can open this database
 * (ADR-0001), or why it cannot, in words for the person.
 */
export function openableCityDb(facts: DatabaseFacts): Result<string, string> {
  if (facts.postgis === undefined) return err("the database has no PostGIS extension");
  if (facts.citydbSchema === "missing") {
    return err(
      "the database has no citydb schema: 3DCityDB has not been set up here, or under another schema name, which EPSq does not read yet",
    );
  }
  if (facts.citydbSchema === "other") {
    return err(
      facts.citydbVersion === undefined
        ? "the citydb schema does not hold a 3DCityDB 5, the version EPSq reads"
        : `EPSq reads 3DCityDB 5; this database is 3DCityDB ${facts.citydbVersion}`,
    );
  }
  return ok(facts.citydbVersion ?? "5");
}
