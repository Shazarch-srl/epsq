/**
 * A new local project (roadmap R12, ADR-0030): a database of a PostgreSQL instance EPSq owns,
 * with PostGIS, a 3DCityDB set up by its own script, the EPSq ledger and a role for daily work
 * that holds only the editor grants. A preparation that fails leaves nothing behind.
 */
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { err, ok, type Result } from "@epsq/core";
import { failureMessage } from "./failure-message.ts";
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
 * Prepares `project` on the instance, then runs `filling`: the steps that put a first model in
 * it, if it does not start empty. On failure, drops what it made, so the same project can be
 * prepared again, and says which step failed.
 */
export async function prepareProject(
  tools: ProjectTools,
  project: NewProject,
  filling: readonly ProjectStep[] = [],
): Promise<Result<void, PreparationFailure>> {
  const { database } = project;
  const maintenance = tools.maintenanceDatabase;
  const steps: readonly ProjectStep[] = [
    ["create the database", () => inDatabase(tools, maintenance, createDatabase(project))],
    ["enable PostGIS", () => inDatabase(tools, database, enablePostgis)],
    ["set up 3DCityDB", () => tools.setUpCityDb(database, project.srid)],
    [
      "create the EPSq ledger",
      () => inDatabase(tools, database, (db) => applyMigrations(db, tools.migrations)),
    ],
    ...filling,
    ["create the role for daily work", () => inDatabase(tools, database, createWorker(project))],
  ];
  return runSteps(tools, project, steps);
}

/** A named step of making a project, as the person reads it when it fails. */
export type ProjectStep = readonly [step: string, run: () => Promise<unknown>];

/**
 * Runs `steps` in order. On the first failure, drops the project's database and role, so the
 * same names can be used again, and says which step failed; also when they cannot be dropped,
 * as when the server has stopped.
 */
export async function runSteps(
  tools: Pick<ProjectTools, "connect" | "maintenanceDatabase">,
  project: ProjectNames,
  steps: readonly ProjectStep[],
): Promise<Result<void, PreparationFailure>> {
  for (const [step, run] of steps) {
    try {
      await run();
    } catch (error) {
      const message = failureMessage(error);
      try {
        await deleteProject(tools, { database: project.database, role: project.worker.role });
      } catch (left) {
        const leftover = `its database ${project.database} may be left on the server`;
        return err({ step, message: `${message} (${leftover}: ${failureMessage(left)})` });
      }
      return err({ step, message });
    }
  }
  return ok(undefined);
}

/** Runs `work` in a session as the owner on `database`, closing it after. */
export async function inDatabase(
  tools: Pick<ProjectTools, "connect">,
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

/** A project's database and worker role, which a preparation or a restore makes. */
export type ProjectNames = Pick<NewProject, "database" | "worker">;

export const createDatabase = (project: ProjectNames) => (db: Queryable) =>
  db.query(`create database ${sqlIdentifier(project.database)}`);

const enablePostgis = (db: Queryable) => db.query("create extension postgis");

/** The worker role, able to log in to this database only, with the editor grants. */
export const createWorker = (project: ProjectNames) => async (db: Queryable) => {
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

/**
 * Drops the project's database, with its model and history, and its worker role, for good; what
 * is not there is not an error.
 */
export const deleteProject = (
  tools: Pick<ProjectTools, "connect" | "maintenanceDatabase">,
  project: { readonly database: string; readonly role: string },
): Promise<void> =>
  inDatabase(tools, tools.maintenanceDatabase, async (db) => {
    await db.query(`drop database if exists ${sqlIdentifier(project.database)} with (force)`);
    await db.query(`drop role if exists ${sqlIdentifier(project.role)}`);
  });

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
 * (https://docs.3dcitydb.org/1.4/first-steps/setup/): no change log, the CRS by EPSG code.
 */
export function runCityDbSetup(setup: CityDbSetup) {
  return (database: string, srid: number): Promise<void> =>
    runProgram(
      setup.psql,
      [
        ...["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", database],
        ...["-v", `srid=${srid}`, "-v", `srs_name=urn:ogc:def:crs:EPSG::${srid}`],
        ...["-v", "changelog=no", "-f", "create-db.sql"],
      ],
      { cwd: setup.scripts, env: setup.env },
    );
}

/**
 * Loads the rows of the SQL file `file` into `database` with `psql`, all or none: a model
 * shipped as data for a project just prepared (ADR-0033). Analyses it too: without statistics
 * PostgreSQL reads the model's first area many times slower, until autovacuum gets to it.
 */
export function runDataLoad(
  login: Pick<CityDbSetup, "psql" | "env">,
  database: string,
  file: string,
): Promise<void> {
  return runProgram(
    login.psql,
    [
      ...["-X", "-q", "-v", "ON_ERROR_STOP=1", "--single-transaction"],
      ...["-d", database, "-f", file, "-c", "analyze"],
    ],
    { env: login.env },
  );
}

/**
 * What a PostgreSQL program stopped on: the server's last `ERROR:` line without its prefix
 * (`psql:create-db.sql:22: ERROR:  The SRID … is not supported.`), whose context lines follow
 * it, or else the program's own last `error:` (`pg_restore: error: input file is too short`).
 */
export function scriptError(stderr: string): string | undefined {
  const lines = stderr.split("\n");
  for (const mark of ["ERROR:", "error:"]) {
    const line = lines.findLast((l) => l.includes(mark));
    if (line !== undefined) return line.slice(line.indexOf(mark) + mark.length).trim();
  }
  return undefined;
}

/** Runs a PostgreSQL program; rejects with what it stopped on. */
export function runProgram(
  program: string,
  args: readonly string[],
  options: { readonly env: Readonly<Record<string, string>>; readonly cwd?: string },
): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      program,
      args,
      { ...options, env: { ...options.env, PGOPTIONS: "-c client_min_messages=warning" } },
      (error, _stdout, stderr) => {
        if (error === null) resolve();
        else reject(new Error(scriptError(stderr) ?? error.message));
      },
    );
  });
}
