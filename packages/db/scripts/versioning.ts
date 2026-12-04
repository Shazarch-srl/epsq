/**
 * Turns a citydb-tool export of every version into CityGML 3.0 Versioning (ADR-0015), reading
 * history from the connected database (PG* environment variables):
 *   citydb export citygml --validity=all -o all.gml …
 *   pnpm --filter @gromatica/db versioning all.gml versioned.gml
 */
import { readFile, writeFile } from "node:fs/promises";
import { toVersioning } from "@gromatica/core";
import pg from "pg";
import { versioningHistory } from "../src/versioning.ts";

const [input, output] = process.argv.slice(2);
if (input === undefined || output === undefined) {
  console.error("usage: versioning <citydb-tool export, --validity=all> <output.gml>");
  process.exit(2);
}
const pool = new pg.Pool();
try {
  const { rows, commits } = await versioningHistory(pool);
  await writeFile(output, toVersioning(await readFile(input, "utf8"), rows, commits));
  console.log(`Wrote ${output}: ${commits.length + 1} versions`);
} finally {
  await pool.end();
}
