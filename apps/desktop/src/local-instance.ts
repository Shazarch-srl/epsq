/**
 * EPSq's own PostgreSQL, where local projects live (ADR-0030). This build does not ship one
 * yet: a developer stands one in with EPSQ_LOCAL_INSTANCE, the owner's URL on a database of the
 * instance that has PostGIS (`postgres://epsq:…@localhost:54320/epsq`), EPSQ_CITYDB_SCRIPTS,
 * the folder of 3DCityDB's `create-db.sql`, and EPSQ_PSQL, a `psql` 17.
 */
import { err, ok, type Result } from "@epsq/core";
import {
  type CrsChoice,
  type PreparationFailure,
  prepareProject,
  readMigrations,
  runCityDbSetup,
  searchProjectedCrs,
} from "@epsq/db";
import pg from "pg";
import type { InstanceAddress, LocalProject } from "./projects.ts";

/** The local instance, as the shell uses it. */
export interface LocalInstance {
  readonly address: InstanceAddress;
  /** Prepares the project's database and worker role, or says which step failed. */
  prepare(project: LocalProject, password: string): Promise<Result<void, PreparationFailure>>;
  /** The projected CRSs a new project can be made in that match `text`. */
  searchCrs(text: string): Promise<CrsChoice[]>;
}

/** The local instance the environment names, or why there is none. */
export function localInstanceFrom(env: NodeJS.ProcessEnv): Result<LocalInstance, string> {
  const url = env.EPSQ_LOCAL_INSTANCE;
  const scripts = env.EPSQ_CITYDB_SCRIPTS;
  const psql = env.EPSQ_PSQL;
  if (!url || !scripts || !psql) {
    return err("EPSq's own PostgreSQL is not part of this build yet");
  }
  const owner = new URL(url);
  const login = {
    host: owner.hostname,
    port: Number(owner.port || 5432),
    user: decodeURIComponent(owner.username),
    password: decodeURIComponent(owner.password),
  };
  const maintenance = owner.pathname.slice(1) || "postgres";
  const connect = async (database: string) => {
    // Notices of what exists already are not news to a preparation.
    const client = new pg.Client({ ...login, database, options: "-c client_min_messages=warning" });
    await client.connect();
    return client;
  };
  const setUpCityDb = runCityDbSetup({
    psql,
    scripts,
    env: {
      PGHOST: login.host,
      PGPORT: String(login.port),
      PGUSER: login.user,
      PGPASSWORD: login.password,
    },
  });
  return ok({
    address: { host: login.host, port: login.port },
    prepare: async (project, password) =>
      prepareProject(
        {
          connect,
          maintenanceDatabase: maintenance,
          setUpCityDb,
          migrations: await readMigrations(),
        },
        {
          database: project.database,
          srid: project.srid,
          worker: { role: project.role, password },
        },
      ),
    searchCrs: async (text) => {
      const db = await connect(maintenance);
      try {
        return await searchProjectedCrs(db, text);
      } finally {
        await db.end();
      }
    },
  });
}
