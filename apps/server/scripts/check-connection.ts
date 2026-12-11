/**
 * The connection check (roadmap R12): reads the database the PG* environment variables name,
 * as the server does at start and without writing, and prints whether EPSq can open it as JSON
 * (`ConnectionReport`). The exit code is 0 when the server can start on it, read-only or ready.
 * `node apps/server/scripts/check-connection.ts [profile.json]`
 */
import { readFile } from "node:fs/promises";
import pg from "pg";
import { type ConnectionReport, openDatabase, reportOf } from "../src/connection.ts";

const [profilePath] = process.argv.slice(2);
const profile: unknown =
  profilePath === undefined ? undefined : JSON.parse(await readFile(profilePath, "utf8"));

// A check answers within seconds, whether or not the host answers.
const client = new pg.Client({ connectionTimeoutMillis: 10_000 });
/** A connection refused, a host not found, a login refused: the message says which. */
const messageOf = (error: unknown): string =>
  // Node tries each address of a host and, when all fail, reports them together, unworded.
  error instanceof AggregateError && error.errors.length > 0
    ? messageOf(error.errors[0])
    : error instanceof Error
      ? error.message
      : String(error);
const refused = await client.connect().then(() => undefined, messageOf);
let report: ConnectionReport;
if (refused !== undefined) {
  report = { state: "unavailable", reason: refused };
} else {
  try {
    report = reportOf(await openDatabase(client, profile === undefined ? {} : { profile }));
  } finally {
    await client.end();
  }
}
console.log(JSON.stringify(report, null, 2));
process.exit(report.state === "unavailable" || report.state === "incompatible" ? 1 : 0);
