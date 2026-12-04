/**
 * Writes the metadata of the connected 3DCityDB (PG* environment variables) to the schema
 * fixture, so upgrades show up as a reviewable diff (ADR-0002).
 *   PGHOST=localhost PGPORT=54320 PGUSER=groma PGPASSWORD=groma-dev-only PGDATABASE=groma \
 *     pnpm --filter @gromatica/db fixture
 */
import { writeFile } from "node:fs/promises";
import pg from "pg";
import { readMetadata } from "../src/metadata.ts";

const pool = new pg.Pool();
try {
  const version = await pool.query<{ version: string }>(
    "select (citydb_pkg.citydb_version()).version as version",
  );
  const metadata = await readMetadata(pool);
  const target = new URL("../../schema/fixtures/citydb-metadata.json", import.meta.url);
  const document = { citydbVersion: version.rows[0]?.version ?? "unknown", ...metadata };
  await writeFile(target, `${JSON.stringify(document, null, 2)}\n`);
  console.log(`Wrote ${target.pathname} (3DCityDB ${document.citydbVersion})`);
} finally {
  await pool.end();
}
