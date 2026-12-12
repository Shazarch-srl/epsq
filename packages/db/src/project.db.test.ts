/**
 * Preparing a local project on the dev PostgreSQL (`pnpm test:db`), whose owner may create
 * databases and roles. Setting up 3DCityDB also runs its shipped scripts with a `psql` 14 or
 * later: set EPSQ_PSQL=<psql>; without it those tests are skipped.
 */
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { probeAccess } from "./access.ts";
import { readDatabaseFacts } from "./database-facts.ts";
import { readMigrations } from "./migrations.ts";
import {
  CITYDB_SCRIPTS,
  type NewProject,
  type ProjectTools,
  prepareProject,
  runCityDbSetup,
  runDataLoad,
} from "./project.ts";

const configured = process.env.PGHOST !== undefined;
const psql = process.env.EPSQ_PSQL;

const env = Object.fromEntries(
  ["PGHOST", "PGPORT", "PGUSER", "PGPASSWORD"].flatMap((k) => {
    const v = process.env[k];
    return v === undefined ? [] : [[k, v]];
  }),
);

/** A project with names no other test run uses. */
const newProject = (srid = 25833): NewProject => {
  const id = randomUUID().slice(0, 8);
  return {
    database: `epsq_test_project_${id}`,
    srid,
    worker: { role: `epsq_test_worker_${id}`, password: `pw-${id}'"` },
  };
};

const tools = async (setUpCityDb: ProjectTools["setUpCityDb"]): Promise<ProjectTools> => ({
  connect: async (database) => {
    const client = new pg.Client({ database, options: "-c client_min_messages=warning" });
    await client.connect();
    return client;
  },
  maintenanceDatabase: "postgres",
  setUpCityDb,
  migrations: await readMigrations(),
});

describe.skipIf(!configured)("prepareProject on PostgreSQL", () => {
  const made: NewProject[] = [];
  const owner = () => new pg.Client({ database: "postgres" });

  afterEach(async () => {
    const db = owner();
    await db.connect();
    for (const p of made.splice(0)) {
      await db.query(`drop database if exists "${p.database}" with (force)`);
      await db.query(`drop role if exists "${p.worker.role}"`);
    }
    await db.end();
  });

  /** Whether the instance has the project's database and role. */
  const leftovers = async (project: NewProject) => {
    const db = owner();
    await db.connect();
    const { rows } = await db.query<{ database: boolean; role: boolean }>(
      `select exists (select 1 from pg_database where datname = $1) as database,
              exists (select 1 from pg_roles where rolname = $2) as role`,
      [project.database, project.worker.role],
    );
    await db.end();
    return rows[0];
  };

  it("drops what it made when a step fails, and names the step", async () => {
    const project = newProject();
    made.push(project);
    const failing = await tools(async () => {
      throw new Error("the setup script stopped");
    });
    expect(await prepareProject(failing, project)).toEqual({
      ok: false,
      error: { step: "set up 3DCityDB", message: "the setup script stopped" },
    });
    expect(await leftovers(project)).toEqual({ database: false, role: false });
  });

  describe.skipIf(psql === undefined)("with 3DCityDB's scripts", () => {
    const setUp = () =>
      runCityDbSetup({ psql: psql ?? "", scripts: CITYDB_SCRIPTS, env: { ...env } });

    it("prepares a 3DCityDB with the ledger that its worker role may edit", async () => {
      const project = newProject();
      made.push(project);
      expect(await prepareProject(await tools(setUp()), project)).toEqual({
        ok: true,
        value: undefined,
      });
      const worker = new pg.Client({
        database: project.database,
        user: project.worker.role,
        password: project.worker.password,
      });
      await worker.connect();
      try {
        expect(await readDatabaseFacts(worker)).toMatchObject({ citydbSchema: "3dcitydb-5" });
        expect(await probeAccess(worker)).toEqual({
          role: project.worker.role,
          ledger: true,
          edit: true,
        });
        const srid = await worker.query("select srid from citydb.database_srs");
        expect(srid.rows).toEqual([{ srid: 25833 }]);
      } finally {
        await worker.end();
      }
    });

    it("fills a project with a model's rows and their statistics, or leaves nothing behind when they do not load", async () => {
      const folder = await mkdtemp(join(tmpdir(), "epsq-data-"));
      const rows = join(folder, "rows.sql");
      const agent = "insert into epsq.agent (kind, name) values ('person', 'Case author');\n";
      const filled = async (sql: string) => {
        await writeFile(rows, sql);
        const project = newProject();
        made.push(project);
        const load = () => runDataLoad({ psql: psql ?? "", env }, project.database, rows);
        const prepared = await prepareProject(await tools(setUp()), project, [
          ["load the model", load],
        ]);
        return { project, prepared };
      };
      try {
        const { project, prepared } = await filled(agent);
        expect(prepared.ok).toBe(true);
        const db = new pg.Client({ database: project.database });
        await db.connect();
        const agents = await db.query("select name from epsq.agent");
        const analysed = await db.query(
          "select reltuples::int as rows from pg_class where oid = 'epsq.agent'::regclass",
        );
        await db.end();
        expect(agents.rows).toEqual([{ name: "Case author" }]);
        expect(analysed.rows).toEqual([{ rows: 1 }]);

        const failed = await filled(`${agent}insert into epsq.nowhere values (1);\n`);
        expect(failed.prepared).toMatchObject({
          ok: false,
          error: { step: "load the model", message: expect.stringContaining("epsq.nowhere") },
        });
        expect(await leftovers(failed.project)).toEqual({ database: false, role: false });
      } finally {
        await rm(folder, { recursive: true });
      }
    });

    it("refuses a CRS PostGIS does not know, and leaves nothing behind", async () => {
      const project = newProject(999_999);
      made.push(project);
      const prepared = await prepareProject(await tools(setUp()), project);
      expect(prepared).toMatchObject({
        ok: false,
        error: { step: "set up 3DCityDB", message: expect.stringMatching(/SRID 999999/) },
      });
      expect(await leftovers(project)).toEqual({ database: false, role: false });
    });
  });
});
