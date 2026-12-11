/**
 * The PostgreSQL on the workstation where EPSq Desktop makes local projects (ADR-0030): what
 * the guided setup reads of it, whether 3DCityDB can be set up there, and the small database
 * the start screen looks up CRSs in before any project exists.
 */
import { err, ok, type Result } from "@epsq/core";
import type { Queryable } from "./queryable.ts";

/** What decides whether local projects can be made on a server. */
export interface ServerFacts {
  /** As PostgreSQL says it, e.g. `17.2`. */
  readonly version: string;
  /** `server_version_num`, e.g. 170002. */
  readonly versionNumber: number;
  /** The signed-in role is a superuser, which only may create the PostGIS extension. */
  readonly superuser: boolean;
  /** The PostGIS version the server can install; absent when PostGIS is not installed. */
  readonly postgis?: string;
}

/** Reads the facts of the server `db` is signed in to. */
export async function readServerFacts(db: Queryable): Promise<ServerFacts> {
  const { rows } = await db.query<{
    version: string;
    version_number: string;
    superuser: boolean;
    postgis: string | null;
  }>(
    `select current_setting('server_version') as version,
            current_setting('server_version_num') as version_number,
            (select rolsuper from pg_catalog.pg_roles where rolname = current_user) as superuser,
            (select default_version from pg_catalog.pg_available_extensions
              where name = 'postgis') as postgis`,
  );
  const row = rows[0];
  if (row === undefined) throw new Error("the server facts query returned no row");
  return {
    version: row.version.split(" ")[0] ?? row.version,
    versionNumber: Number(row.version_number),
    superuser: row.superuser,
    ...(row.postgis === null ? {} : { postgis: row.postgis }),
  };
}

/** 3DCityDB 5.2's minimums (https://docs.3dcitydb.org/1.4/first-steps/requirements/). */
const MIN_POSTGRESQL = { number: 150000, name: "15" };
const MIN_POSTGIS = [3, 3] as const;

/** The PostGIS version when local projects can be made on this server, or why not, in words. */
export function localServerSuits(facts: ServerFacts): Result<string, string> {
  if (facts.versionNumber < MIN_POSTGRESQL.number) {
    return err(
      `3DCityDB needs PostgreSQL ${MIN_POSTGRESQL.name} or later; this computer has PostgreSQL ${facts.version}`,
    );
  }
  if (facts.postgis === undefined) return err("PostGIS is not installed for this PostgreSQL");
  const [major = 0, minor = 0] = facts.postgis.split(".").map(Number);
  if (major < MIN_POSTGIS[0] || (major === MIN_POSTGIS[0] && minor < MIN_POSTGIS[1])) {
    return err(
      `3DCityDB needs PostGIS ${MIN_POSTGIS.join(".")} or later; this PostgreSQL has PostGIS ${facts.postgis}`,
    );
  }
  if (!facts.superuser) {
    return err(
      "the account EPSq signed in with is not a superuser, so it cannot add PostGIS to a new project",
    );
  }
  return ok(facts.postgis);
}

/** The database the start screen looks up projected CRSs in: PostGIS's `spatial_ref_sys`. */
export const CRS_CATALOG = "epsq_catalog";

/**
 * Makes the CRS catalog on the server if it is not there: a database with PostGIS and nothing
 * else. `maintenance` is a session on another database of the server; `connect` opens one on
 * the catalog.
 */
export async function prepareCrsCatalog(
  maintenance: Queryable,
  connect: (database: string) => Promise<Queryable & { end(): Promise<void> }>,
): Promise<void> {
  const { rows } = await maintenance.query(
    "select 1 from pg_catalog.pg_database where datname = $1",
    [CRS_CATALOG],
  );
  if (rows.length === 0) await maintenance.query(`create database ${CRS_CATALOG}`);
  const catalog = await connect(CRS_CATALOG);
  try {
    await catalog.query("create extension if not exists postgis");
  } finally {
    await catalog.end();
  }
}
