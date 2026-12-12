/**
 * Backups of local projects and their restore as new projects (roadmap R12). A backup is the
 * whole project database in `pg_dump`'s custom format, so the model and its ledger are always
 * kept and restored together; it holds no role and no grant, which a restore makes anew.
 */
import { ok, type Result } from "@epsq/core";
import { openableCityDb, readDatabaseFacts } from "./database-facts.ts";
import { applyMigrations, type Migration } from "./migrations.ts";
import {
  createDatabase,
  createWorker,
  inDatabase,
  type OwnerSession,
  type PreparationFailure,
  type ProjectNames,
  type ProjectStep,
  runProgram,
  runSteps,
} from "./project.ts";
import type { Queryable } from "./queryable.ts";

/** Where the installation's `pg_dump` and `pg_restore` are, and how they log in. */
export interface DumpPrograms {
  readonly pgDump: string;
  readonly pgRestore: string;
  /** The libpq variables of the owner's login (PGHOST, PGPORT, PGUSER, PGPASSWORD). */
  readonly env: Readonly<Record<string, string>>;
}

/** Writes `database` to `file`; rejects with what `pg_dump` stopped on. */
export function runBackup(programs: DumpPrograms, database: string, file: string) {
  return runProgram(programs.pgDump, ["--format=custom", "--file", file, "--dbname", database], {
    env: programs.env,
  });
}

/**
 * Restores `file` into the empty `database`; rejects with what `pg_restore` stopped on. Owners
 * and grants are left out: the restoring login owns what it restores.
 */
export function runRestore(programs: DumpPrograms, database: string, file: string) {
  return runProgram(
    programs.pgRestore,
    ["--no-owner", "--no-privileges", "--exit-on-error", "--dbname", database, file],
    { env: programs.env },
  );
}

/** How a restore reaches the instance. */
export interface RestoreTools {
  /** Opens a session as the instance's owner on `database`. */
  readonly connect: (database: string) => Promise<OwnerSession>;
  /** The database of the instance from which the owner creates and drops others. */
  readonly maintenanceDatabase: string;
  /** Restores the backup into the empty `database`; throws with the program's message. */
  readonly restore: (database: string) => Promise<void>;
  readonly migrations: readonly Migration[];
}

/**
 * Restores a backup as the new project `project`, brings its ledger up to this EPSq's
 * migrations and gives it its own worker role. Returns the model's CRS (EPSG code). On failure,
 * drops what it made and says which step failed.
 */
export async function restoreProject(
  tools: RestoreTools,
  project: ProjectNames,
): Promise<Result<number, PreparationFailure>> {
  const { database } = project;
  const maintenance = tools.maintenanceDatabase;
  let srid = 0;
  const steps: readonly ProjectStep[] = [
    ["create the database", () => inDatabase(tools, maintenance, createDatabase(project))],
    ["restore the backup", () => tools.restore(database)],
    [
      "read the restored model",
      () =>
        inDatabase(tools, database, async (db) => {
          srid = await restoredSrid(db);
        }),
    ],
    [
      "bring the EPSq ledger up to date",
      () => inDatabase(tools, database, (db) => applyMigrations(db, tools.migrations)),
    ],
    [
      // A backup carries no statistics: without them the first reads are many times slower.
      "gather the model's statistics",
      () => inDatabase(tools, database, (db) => db.query("analyze")),
    ],
    ["create the role for daily work", () => inDatabase(tools, database, createWorker(project))],
  ];
  const restored = await runSteps(tools, project, steps);
  return restored.ok ? ok(srid) : restored;
}

/** The restored model's CRS; throws, in words for the person, when it is not a 3DCityDB 5. */
async function restoredSrid(db: Queryable): Promise<number> {
  const openable = openableCityDb(await readDatabaseFacts(db));
  if (!openable.ok) throw new Error(`the backup is not an EPSq project: ${openable.error}`);
  const { rows } = await db.query<{ srid: number }>("select srid from citydb.database_srs");
  const row = rows[0];
  if (row === undefined) throw new Error("the restored 3DCityDB names no CRS");
  return row.srid;
}
