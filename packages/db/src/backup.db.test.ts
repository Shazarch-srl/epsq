/**
 * Backing up a local project and restoring it as a new one, on the dev PostgreSQL
 * (`pnpm test:db`). Needs EPSQ_PSQL=<psql>, with `pg_dump` and `pg_restore` beside it.
 */

import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { probeAccess } from "./access.ts";
import { type DumpPrograms, restoreProject, runBackup, runRestore } from "./backup.ts";
import { readMigrations } from "./migrations.ts";
import {
  CITYDB_SCRIPTS,
  type NewProject,
  type ProjectNames,
  prepareProject,
  runCityDbSetup,
} from "./project.ts";

const psql = process.env.EPSQ_PSQL;
const env = Object.fromEntries(
  ["PGHOST", "PGPORT", "PGUSER", "PGPASSWORD"].flatMap((k) => {
    const v = process.env[k];
    return v === undefined ? [] : [[k, v]];
  }),
);
const bin = dirname(psql ?? "");
const programs: DumpPrograms = {
  pgDump: join(bin, "pg_dump"),
  pgRestore: join(bin, "pg_restore"),
  env,
};

/** Names no other test run uses. */
const names = (): ProjectNames => {
  const id = randomUUID().slice(0, 8);
  return {
    database: `epsq_test_backup_${id}`,
    worker: { role: `epsq_test_backup_worker_${id}`, password: `pw-${id}` },
  };
};

const connect = async (database: string) => {
  const client = new pg.Client({ database, options: "-c client_min_messages=warning" });
  await client.connect();
  return client;
};

describe.skipIf(process.env.PGHOST === undefined || psql === undefined)(
  "backup and restore on PostgreSQL",
  () => {
    const made: ProjectNames[] = [];
    let folder = "";

    afterEach(async () => {
      const db = await connect("postgres");
      for (const p of made.splice(0)) {
        await db.query(`drop database if exists "${p.database}" with (force)`);
        await db.query(`drop role if exists "${p.worker.role}"`);
      }
      await db.end();
      if (folder !== "") await rm(folder, { recursive: true, force: true });
    });

    const restoreTools = async (file: string) => ({
      connect,
      maintenanceDatabase: "postgres",
      restore: (database: string) => runRestore(programs, database, file),
      migrations: await readMigrations(),
    });

    it("restores a backup as a new project, with its CRS, ledger, statistics and own worker", async () => {
      const original: NewProject = { ...names(), srid: 7415 };
      made.push(original);
      const prepared = await prepareProject(
        {
          connect,
          maintenanceDatabase: "postgres",
          setUpCityDb: runCityDbSetup({ psql: psql ?? "", scripts: CITYDB_SCRIPTS, env }),
          migrations: await readMigrations(),
        },
        original,
      );
      expect(prepared.ok).toBe(true);
      folder = await mkdtemp(join(tmpdir(), "epsq-backup-"));
      const file = join(folder, "project.backup");
      await runBackup(programs, original.database, file);

      const copy = names();
      made.push(copy);
      expect(await restoreProject(await restoreTools(file), copy)).toEqual({
        ok: true,
        value: 7415,
      });
      const worker = new pg.Client({
        database: copy.database,
        user: copy.worker.role,
        password: copy.worker.password,
      });
      await worker.connect();
      try {
        expect(await probeAccess(worker)).toEqual({
          role: copy.worker.role,
          ledger: true,
          edit: true,
        });
        const { rows } = await worker.query<{ granted: boolean }>(
          "select has_table_privilege($1, 'citydb.feature', 'select') as granted",
          [original.worker.role],
        );
        expect(rows).toEqual([{ granted: false }]);
        const analysed = await worker.query(
          "select reltuples > 0 as known from pg_class where oid = 'citydb.objectclass'::regclass",
        );
        expect(analysed.rows).toEqual([{ known: true }]);
      } finally {
        await worker.end();
      }
    });

    it("refuses a file that is not a backup, and leaves nothing behind", async () => {
      folder = await mkdtemp(join(tmpdir(), "epsq-backup-"));
      const file = join(folder, "notes.backup");
      await writeFile(file, "not a backup");
      const copy = names();
      made.push(copy);
      const restored = await restoreProject(await restoreTools(file), copy);
      expect(restored).toMatchObject({ ok: false, error: { step: "restore the backup" } });
      const db = await connect("postgres");
      const { rows } = await db.query(
        "select 1 from pg_database where datname = $1 union all select 1 from pg_roles where rolname = $2",
        [copy.database, copy.worker.role],
      );
      await db.end();
      expect(rows).toEqual([]);
    });
  },
);
