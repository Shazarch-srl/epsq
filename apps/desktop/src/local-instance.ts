/**
 * The local server, where local projects live (ADR-0030): a PostgreSQL on this computer that
 * the guided setup found and checked, used through the account it signed in with to prepare
 * projects and look up CRSs. Daily work uses each project's own role instead.
 */
import { err, ok, type Result } from "@epsq/core";
import {
  CRS_CATALOG,
  type CrsChoice,
  type PreparationFailure,
  prepareCrsCatalog,
  prepareProject,
  readMigrations,
  runCityDbSetup,
  searchProjectedCrs,
} from "@epsq/db";
import pg from "pg";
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

/** The local server, as the shell uses it. */
export interface LocalInstance {
  readonly address: InstanceAddress;
  /** Prepares the project's database and worker role, or says which step failed. */
  prepare(project: LocalProject, password: string): Promise<Result<void, PreparationFailure>>;
  /** The projected CRSs a new project can be made in that match `text`. */
  searchCrs(text: string): Promise<CrsChoice[]>;
  /** Makes the database the CRS search reads, if it is not there. */
  prepareCatalog(): Promise<void>;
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
  const setUpCityDb = runCityDbSetup({
    psql: config.psql,
    scripts: options.scripts,
    env: {
      PGHOST: HOST,
      PGPORT: String(config.port),
      PGUSER: config.user,
      ...(password === "" ? {} : { PGPASSWORD: password }),
    },
  });
  return {
    address: { host: HOST, port: config.port },
    prepare: async (project, worker) =>
      prepareProject(
        {
          connect,
          maintenanceDatabase: MAINTENANCE,
          setUpCityDb,
          migrations: await readMigrations(),
        },
        {
          database: project.database,
          srid: project.srid,
          worker: { role: project.role, password: worker },
        },
      ),
    searchCrs: async (text) => {
      const db = await connect(CRS_CATALOG);
      try {
        return await searchProjectedCrs(db, text);
      } finally {
        await db.end();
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
  };
}
