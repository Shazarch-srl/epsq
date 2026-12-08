/**
 * CityGML 3.0 Versioning from citydb-tool exports, one per Version (ADR-0015, ADR-0023), with
 * history read from the connected database (PG* environment variables). exchange.sh runs it:
 *   versioning exports [objectid…]   one line per export: validity time ("now") and SQL filter
 *   versioning join <out.gml> <export.gml…>   the exports, in that order, joined
 */
import { readFile, writeFile } from "node:fs/promises";
import { toVersioning, versionExports } from "@epsq/core";
import pg from "pg";
import { versioningHistory } from "../src/versioning.ts";

const [command, ...args] = process.argv.slice(2);
const usage = "usage: versioning exports [objectid…] | versioning join <out.gml> <export.gml…>";
const quoted = (text: string) => `'${text.replace(/'/g, "''")}'`;

const pool = new pg.Pool();
try {
  const { rows, commits } = await versioningHistory(pool);
  const plan = versionExports(commits);
  if (command === "exports") {
    for (const { at, createdAfter } of plan) {
      const where = [
        ...(createdAfter === undefined ? [] : [`creation_date > ${quoted(createdAfter)}`]),
        ...(args.length === 0 ? [] : [`objectid in (${args.map(quoted).join(", ")})`]),
      ];
      const filter = `select id from citydb.feature${where.length === 0 ? "" : ` where ${where.join(" and ")}`}`;
      console.log(`${at ?? "now"}\t${filter}`);
    }
  } else if (command === "join" && args.length >= 2) {
    const [output = "", ...files] = args;
    if (files.length !== plan.length) {
      console.error(`Expected ${plan.length} exports, one per line of "versioning exports".`);
      process.exitCode = 1;
    } else {
      const exports = await Promise.all(
        files.map(async (file, i) => ({ ...plan[i], xml: await readFile(file, "utf8") })),
      );
      await writeFile(output, toVersioning(exports, rows, commits));
      console.log(`Joined ${files.length} exports: ${commits.length + 1} Versions`);
    }
  } else {
    console.error(usage);
    process.exitCode = 2;
  }
} finally {
  await pool.end();
}
