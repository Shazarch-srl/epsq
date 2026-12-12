/**
 * The EPSq migrations: forward-only SQL files in `migrations/`, applied in name order, each
 * once, tracked in `epsq.schema_migration`. Each file holds its own transaction.
 */
import { readdir, readFile } from "node:fs/promises";
import type { Queryable } from "./queryable.ts";

/** One migration file. */
export interface Migration {
  /** The file name, e.g. `0001_ledger.sql`: it orders and tracks the migration. */
  readonly name: string;
  readonly sql: string;
}

/** The migrations shipped with this package, in the order they apply. */
export async function readMigrations(): Promise<Migration[]> {
  const dir = new URL("../migrations/", import.meta.url);
  const names = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  return Promise.all(
    names.map(async (name) => ({ name, sql: await readFile(new URL(name, dir), "utf8") })),
  );
}

/**
 * Applies the migrations the database has not had yet, in order, and returns their names.
 * `db` must run several statements in one query (a pg client or pool, not PGlite's `query`).
 */
export async function applyMigrations(
  db: Queryable,
  migrations: readonly Migration[],
): Promise<string[]> {
  await db.query(`
    -- The ledger was the groma schema until 2026-12-07: a database from before keeps its
    -- ledger, tracking table included, under the new name, so nothing is applied twice.
    do $$
    begin
      if to_regnamespace('groma') is not null and to_regnamespace('epsq') is null then
        alter schema groma rename to epsq;
      end if;
    end $$;
    create schema if not exists epsq;
    create table if not exists epsq.schema_migration (
      name        text primary key,
      applied_at  timestamptz not null default now()
    );`);
  const { rows } = await db.query<{ name: string }>("select name from epsq.schema_migration");
  const done = new Set(rows.map((r) => r.name));
  const applied: string[] = [];
  for (const migration of migrations) {
    if (done.has(migration.name)) continue;
    await db.query(migration.sql);
    await db.query("insert into epsq.schema_migration (name) values ($1)", [migration.name]);
    applied.push(migration.name);
  }
  return applied;
}
