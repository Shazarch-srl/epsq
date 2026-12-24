/**
 * The local server, where local projects live (ADR-0030): a PostgreSQL on this computer that
 * the guided setup found and checked, used through the account it signed in with to prepare
 * projects and look up CRSs. Daily work uses each project's own role instead.
 */

import { basename, dirname, join } from "node:path";
import { err, ok, type Result } from "@epsq/core";
import {
  type CodelistInput,
  CRS_CATALOG,
  type CrsChoice,
  type DumpPrograms,
  deleteProject,
  inDatabase,
  type PreparationFailure,
  prepareCrsCatalog,
  prepareProject,
  readMigrations,
  registerCodelist,
  restoreProject,
  runBackup,
  runCityDbSetup,
  runDataLoad,
  runRestore,
  searchProjectedCrs,
} from "@epsq/db";
import pg from "pg";
import { signInProblem } from "./local-setup.ts";
import type { InstanceAddress, LocalProject } from "./projects.ts";

/** The local server's settings, as the setup keeps them; its password is a secret. */
export interface LocalServerConfig {
  readonly port: number;
  /** The account that prepares projects: a superuser, as PostGIS needs. */
  readonly user: string;
  /** The installation's `psql`, which runs 3DCityDB's setup script. */
  readonly psql: string;
}

/** Reads the kept settings back, or says why they cannot be read. */
export function parseLocalServerConfig(text: string): Result<LocalServerConfig, string> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return err(error instanceof Error ? error.message : String(error));
  }
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const port = v.port;
  if (
    typeof port !== "number" ||
    !Number.isInteger(port) ||
    typeof v.user !== "string" ||
    v.user === "" ||
    typeof v.psql !== "string" ||
    v.psql === ""
  ) {
    return err("it does not name a port, an account and psql");
  }
  return ok({ port, user: v.user, psql: v.psql });
}

/** A model a new project starts with instead of an empty one (ADR-0033). */
export interface StartingModel {
  /** The SQL file of its rows. */
  readonly data: string;
  /** The code lists its codes come from, registered beside it. */
  readonly codeLists: readonly CodelistInput[];
}

/** The local server, as the shell uses it. */
export interface LocalInstance {
  readonly address: InstanceAddress;
  /** Whether the server lets EPSq in now, or why not and what to do: it may be stopped. */
  answers(): Promise<Result<void, string>>;
  /**
   * Prepares the project's database and worker role, empty or holding `model`, or says which
   * step failed.
   */
  prepare(
    project: LocalProject,
    password: string,
    model?: StartingModel,
  ): Promise<Result<void, PreparationFailure>>;
  /** The projected CRSs a new project can be made in that match `text`; or as `answers`. */
  searchCrs(text: string): Promise<Result<CrsChoice[], string>>;
  /** Makes the database the CRS search reads, if it is not there. */
  prepareCatalog(): Promise<void>;
  /** Writes the project's database to `file`; rejects with what `pg_dump` stopped on. */
  backup(project: LocalProject, file: string): Promise<void>;
  /** Deletes the project's database and worker role, for good. */
  delete(project: LocalProject): Promise<void>;
  /**
   * Restores `file` as the project's database and worker role (with `password`): the model's
   * CRS, or which step failed.
   */
  restore(
    project: LocalProject,
    password: string,
    file: string,
  ): Promise<Result<number, PreparationFailure>>;
}

/** The server on this computer every local server listens on. */
const HOST = "localhost";
/** The database every PostgreSQL installation has, from which others are created. */
const MAINTENANCE = "postgres";

/** The local server the setup kept; `scripts` is the folder of 3DCityDB's `create-db.sql`. */
export function localInstance(options: {
  readonly config: LocalServerConfig;
  readonly password: string;
  readonly scripts: string;
}): LocalInstance {
  const { config, password } = options;
  const login = {
    host: HOST,
    port: config.port,
    user: config.user,
    // Postgres.app signs its own account in without one.
    ...(password === "" ? {} : { password }),
  };
  const connect = async (database: string) => {
    // Notices of what exists already are not news to a preparation.
    const client = new pg.Client({ ...login, database, options: "-c client_min_messages=warning" });
    await client.connect();
    return client;
  };
  const signIn = (database: string) =>
    connect(database).then(ok, (error: unknown) => err(signInProblem(error, config)));
  const env = {
    PGHOST: HOST,
    PGPORT: String(config.port),
    PGUSER: config.user,
    ...(password === "" ? {} : { PGPASSWORD: password }),
  };
  const setUpCityDb = runCityDbSetup({ psql: config.psql, scripts: options.scripts, env });
  const programs: DumpPrograms = {
    pgDump: beside(config.psql, "pg_dump"),
    pgRestore: beside(config.psql, "pg_restore"),
    env,
  };
  const worker = (project: LocalProject, secret: string) => ({
    database: project.database,
    worker: { role: project.role, password: secret },
  });
  return {
    address: { host: HOST, port: config.port },
    answers: async () => {
      const db = await signIn(MAINTENANCE);
      if (!db.ok) return db;
      await db.value.end();
      return ok(undefined);
    },
    prepare: async (project, password, model) =>
      prepareProject(
        {
          connect,
          maintenanceDatabase: MAINTENANCE,
          setUpCityDb,
          migrations: await readMigrations(),
        },
        { ...worker(project, password), srid: project.srid },
        model === undefined
          ? []
          : [
              [
                "load the model",
                () => runDataLoad({ psql: config.psql, env }, project.database, model.data),
              ],
              [
                "register its code lists",
                () =>
                  inDatabase({ connect }, project.database, async (db) => {
                    for (const list of model.codeLists) await registerCodelist(db, list);
                  }),
              ],
            ],
      ),
    searchCrs: async (text) => {
      const db = await signIn(CRS_CATALOG);
      if (!db.ok) return db;
      try {
        return ok(await searchProjectedCrs(db.value, text));
      } finally {
        await db.value.end();
      }
    },
    prepareCatalog: async () => {
      const db = await connect(MAINTENANCE);
      try {
        await prepareCrsCatalog(db, connect);
      } finally {
        await db.end();
      }
    },
    delete: (project) => deleteProject({ connect, maintenanceDatabase: MAINTENANCE }, project),
    backup: (project, file) => runBackup(programs, project.database, file),
    restore: async (project, password, file) =>
      restoreProject(
        {
          connect,
          maintenanceDatabase: MAINTENANCE,
          restore: (database) => runRestore(programs, database, file),
          migrations: await readMigrations(),
        },
        worker(project, password),
      ),
  };
}

/** Another program of the installation `psql` belongs to (`pg_dump`, or `pg_dump.exe`). */
export function beside(psql: string, program: string): string {
  return join(dirname(psql), basename(psql).replace(/^psql/, program));
}
