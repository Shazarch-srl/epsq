/**
 * A new local project (roadmap R12, ADR-0030): a database of a PostgreSQL instance EPSq owns,
 * with PostGIS, a 3DCityDB set up by its own script, the EPSq ledger and a role for daily work
 * that holds only the editor grants. A preparation that fails leaves nothing behind.
 */
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { err, ok, type Result } from "@epsq/core";
import { grantEditing } from "./grants.ts";
import { applyMigrations, type Migration } from "./migrations.ts";
import { type Queryable, sqlIdentifier } from "./queryable.ts";

/** What a new project is made of. */
export interface NewProject {
  /** The new database's name; no database of the instance may have it yet. */
  readonly database: string;
  /** The EPSG code of the model's CRS, which 3DCityDB fixes when it is set up. */
  readonly srid: number;
  /** The login role daily work uses; no role of the instance may have its name yet. */
  readonly worker: { readonly role: string; readonly password: string };
}

/** A session as the instance's owner, on one database. */
export interface OwnerSession extends Queryable {
  end(): Promise<void>;
}

/** How a preparation reaches the instance. */
export interface ProjectTools {
  /** Opens a session as the instance's owner on `database`. */
  readonly connect: (database: string) => Promise<OwnerSession>;
  /** The database of the instance, not the project's, from which the owner creates and drops it. */
  readonly maintenanceDatabase: string;
  /** Runs 3DCityDB's setup script on `database`; throws with the script's message. */
  readonly setUpCityDb: (database: string, srid: number) => Promise<void>;
  readonly migrations: readonly Migration[];
}

/** The step of a preparation that failed, and why, in the instance's words. */
export interface PreparationFailure {
  readonly step: string;
  readonly message: string;
}

/**
 * Prepares `project` on the instance. On failure, drops what it made, so the same project can
 * be prepared again, and says which step failed.
 */
export async function prepareProject(
  tools: ProjectTools,
  project: NewProject,
): Promise<Result<void, PreparationFailure>> {
  const { database } = project;
  const maintenance = tools.maintenanceDatabase;
  const steps: readonly (readonly [string, () => Promise<unknown>])[] = [
    ["create the database", () => inDatabase(tools, maintenance, createDatabase(project))],
    ["enable PostGIS", () => inDatabase(tools, database, enablePostgis)],
    ["set up 3DCityDB", () => tools.setUpCityDb(database, project.srid)],
    [
      "create the EPSq ledger",
      () => inDatabase(tools, database, (db) => applyMigrations(db, tools.migrations)),
    ],
    ["create the role for daily work", () => inDatabase(tools, database, createWorker(project))],
  ];
  for (const [step, run] of steps) {
    try {
      await run();
    } catch (error) {
      await inDatabase(tools, maintenance, dropProject(project));
      return err({ step, message: error instanceof Error ? error.message : String(error) });
    }
  }
  return ok(undefined);
}

/** Runs `work` in a session as the owner on `database`, closing it after. */
async function inDatabase(
  tools: ProjectTools,
  database: string,
  work: (db: Queryable) => Promise<unknown>,
) {
  const db = await tools.connect(database);
  try {
    await work(db);
  } finally {
    await db.end();
  }
}

const createDatabase = (project: NewProject) => (db: Queryable) =>
  db.query(`create database ${sqlIdentifier(project.database)}`);

const enablePostgis = (db: Queryable) => db.query("create extension postgis");

/** The worker role, able to log in to this database only, with the editor grants. */
const createWorker = (project: NewProject) => async (db: Queryable) => {
  const { role, password } = project.worker;
  // format() quotes the password as a literal: DDL takes no parameters.
  const { rows } = await db.query<{ sql: string }>(
    "select format('create role %I login password %L', $1::text, $2::text) as sql",
    [role, password],
  );
  const create = rows[0];
  if (create === undefined) throw new Error("format() returned no row");
  await db.query(create.sql);
  await grantEditing(db, role);
};

/** Drops the project's database and worker role, if made; what is not there is not an error. */
const dropProject = (project: NewProject) => async (db: Queryable) => {
  await db.query(`drop database if exists ${sqlIdentifier(project.database)} with (force)`);
  await db.query(`drop role if exists ${sqlIdentifier(project.worker.role)}`);
};

/**
 * The 3DCityDB setup scripts EPSq ships: its release's `postgresql/sql-scripts`, unchanged
 * (`packages/db/citydb`, whose README says how to update them).
 */
export const CITYDB_SCRIPTS = fileURLToPath(new URL("../citydb/sql-scripts/", import.meta.url));

/** Where 3DCityDB's PostgreSQL setup scripts and `psql` are, and how `psql` logs in. */
export interface CityDbSetup {
  /** The `psql` executable. */
  readonly psql: string;
  /** The folder of 3DCityDB's `create-db.sql` (its `postgresql/sql-scripts`). */
  readonly scripts: string;
  /** The libpq variables of the owner's login (PGHOST, PGPORT, PGUSER, PGPASSWORD). */
  readonly env: Readonly<Record<string, string>>;
}

/**
 * Runs 3DCityDB's own `create-db.sql` with `psql`, as its setup instructions do
 * (https://docs.3dcitydb.org/1.3/first-steps/setup/): no change log, the CRS by EPSG code.
 */
export function runCityDbSetup(setup: CityDbSetup) {
  return (database: string, srid: number): Promise<void> =>
    new Promise((resolve, reject) => {
      const args = [
        ...["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", database],
        ...["-v", `srid=${srid}`, "-v", `srs_name=urn:ogc:def:crs:EPSG::${srid}`],
        ...["-v", "changelog=no", "-f", "create-db.sql"],
      ];
      execFile(
        setup.psql,
        args,
        { cwd: setup.scripts, env: { ...setup.env, PGOPTIONS: "-c client_min_messages=warning" } },
        (error, _stdout, stderr) => {
          if (error === null) resolve();
          else reject(new Error(scriptError(stderr) ?? error.message));
        },
      );
    });
}

/**
 * What a script stopped on: psql's last `ERROR:` line without its prefix
 * (`psql:create-db.sql:22: ERROR:  The SRID … is not supported.`); its context lines follow it.
 */
export function scriptError(stderr: string): string | undefined {
  const line = stderr.split("\n").findLast((l) => l.includes("ERROR:"));
  return line?.slice(line.indexOf("ERROR:") + "ERROR:".length).trim();
}
