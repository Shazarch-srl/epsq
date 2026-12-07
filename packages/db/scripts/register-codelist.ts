/**
 * Registers a GML dictionary as a code list in the connected 3DCityDB (PG* environment
 * variables), under the URL that names it, for profiles to point at (ADR-0013):
 *   pnpm --filter @epsq/db register-codelist BuildingFunctionTypeAdV.xml <url> bldg:BuildingFunctionValue
 * A list already registered with that URL and type is left as it is.
 */
import { readFile } from "node:fs/promises";
import { parseDictionary } from "@epsq/schema";
import pg from "pg";
import { registerCodelist } from "../src/codelists.ts";

const [file, url, type] = process.argv.slice(2);
if (file === undefined || url === undefined || type === undefined) {
  console.error("usage: register-codelist <dictionary.xml> <url> <codelist type>");
  process.exit(2);
}
const parsed = parseDictionary(await readFile(file, "utf8"));
if (!parsed.ok) {
  console.error(`${file}: ${parsed.problem}`);
  process.exit(1);
}
const pool = new pg.Pool();
try {
  const registered = await registerCodelist(pool, { url, type, entries: parsed.entries });
  console.log(
    registered
      ? `Registered ${url} (${type}): ${parsed.entries.length} codes`
      : `${url} (${type}) is already registered`,
  );
} finally {
  await pool.end();
}
