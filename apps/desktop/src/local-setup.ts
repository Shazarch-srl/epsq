/**
 * The guided setup of the local server (ADR-0030): finds PostgreSQL's programs where the usual
 * installers put them, signs in to the server on this computer as the account its installer
 * made, and says what is missing in a form the start screen turns into steps.
 */
import { access } from "node:fs/promises";
import path from "node:path";
import { failureMessage, localServerSuits, readServerFacts } from "@epsq/db";
import pg from "pg";
import type {
  InstallKind,
  LocalServerInput,
  LocalServerReport,
  Platform,
} from "../../web/src/desktop-types.ts";

/**
 * The PostgreSQL versions whose folders are looked in, newest first: from some not released
 * yet, so a new release needs no update, down to 14, the oldest 3DCityDB accepts.
 */
const VERSIONS = Array.from({ length: 12 }, (_, i) => 25 - i);

/** A folder where an installer puts `psql`, and which installer it is. */
export interface ProgramFolder {
  readonly install: InstallKind;
  readonly bin: string;
}

/** Where the usual installers of `platform` put PostgreSQL's programs, most likely first. */
export function programFolders(platform: Platform, env: NodeJS.ProcessEnv): ProgramFolder[] {
  if (platform === "win32") {
    const programs = env.ProgramFiles ?? "C:\\Program Files";
    return VERSIONS.map((v) => ({
      install: "edb",
      bin: path.win32.join(programs, "PostgreSQL", String(v), "bin"),
    }));
  }
  if (platform === "darwin") {
    const brew = ["/opt/homebrew", "/usr/local"];
    return [
      { install: "postgres-app", bin: "/Applications/Postgres.app/Contents/Versions/latest/bin" },
      ...VERSIONS.map((v) => ({ install: "edb" as const, bin: `/Library/PostgreSQL/${v}/bin` })),
      ...brew.flatMap((prefix) =>
        VERSIONS.map((v) => ({
          install: "homebrew" as const,
          bin: `${prefix}/opt/postgresql@${v}/bin`,
        })),
      ),
      // libpq alone is the client: `psql` without a server.
      ...brew.flatMap((prefix) =>
        [...VERSIONS.map((v) => `libpq@${v}`), "libpq"].map((formula) => ({
          install: "client" as const,
          bin: `${prefix}/opt/${formula}/bin`,
        })),
      ),
    ];
  }
  return [
    ...VERSIONS.map((v) => ({ install: "system" as const, bin: `/usr/lib/postgresql/${v}/bin` })),
    { install: "system", bin: "/usr/bin" },
  ];
}

/** The first `psql` found in the usual folders, with the installer it came with. */
export async function findPsql(
  platform: Platform,
  env: NodeJS.ProcessEnv,
): Promise<{ readonly install: InstallKind; readonly psql: string } | undefined> {
  const name = platform === "win32" ? "psql.exe" : "psql";
  const join = platform === "win32" ? path.win32.join : path.posix.join;
  for (const folder of programFolders(platform, env)) {
    const psql = join(folder.bin, name);
    try {
      await access(psql);
      return { install: folder.install, psql };
    } catch {
      // Not installed there: look in the next folder.
    }
  }
  return undefined;
}

/** Why signing in failed, as far as the setup's next step is concerned. */
export type ConnectFailure = "refused" | "password" | "no-role" | "no-answer" | "other";

/** Sorts a failed sign-in: no server, a password wanted or wrong, an unknown role, no answer, or else. */
export function connectFailure(error: unknown): ConnectFailure {
  // Node tries ::1 and 127.0.0.1 for localhost and reports both in an AggregateError.
  const first = error instanceof AggregateError ? error.errors[0] : error;
  const { code, message } = (first ?? {}) as { code?: string; message?: string };
  if (code === "ECONNREFUSED") return "refused";
  if (code === "28P01" || /password/i.test(message ?? "")) return "password";
  if (code === "28000" && /does not exist/.test(message ?? "")) return "no-role";
  // pg's own words when `connectionTimeoutMillis` runs out, then the server's when its wait does.
  if (/^timeout expired$|authentication due to timeout/.test(message ?? "")) return "no-answer";
  return "other";
}

/**
 * Why the kept local server did not sign EPSq in, and what to do when it is only stopped; `psql`
 * is its installation's, which tells how it starts. Whole sentences.
 */
export function signInProblem(
  error: unknown,
  server: { readonly port: number; readonly psql: string },
): string {
  if (connectFailure(error) !== "refused") {
    return `The local server did not let EPSq in: ${failureMessage(error)}.`;
  }
  const start = server.psql.includes("/Postgres.app/")
    ? "Open Postgres.app and click Start"
    : "Start its service";
  return `PostgreSQL is not running on port ${server.port} of this computer. ${start}, then try again.`;
}

/** What to say of a server that takes the connection and then does not answer. */
const noAnswer = (platform: Platform) =>
  platform === "darwin"
    ? "PostgreSQL did not answer: when Postgres.app asks whether EPSq may connect, allow it, then check again"
    : "PostgreSQL did not answer within a minute";

/**
 * How long a sign-in may take: as long as PostgreSQL waits for one by default, because
 * Postgres.app asks the person first whether EPSq may connect. No server refuses at once.
 */
const SIGN_IN_MILLIS = 60_000;

/**
 * The accounts to try: the one the person named, else those the installers make (the computer
 * account in Postgres.app, `postgres` in the EDB installer and on Linux).
 */
export function loginsFor(platform: Platform, account: string, input: LocalServerInput): string[] {
  if (input.user !== undefined) return [input.user];
  return platform === "darwin" ? [account, "postgres"] : ["postgres"];
}

/** What the setup found, and, when the server is ready, the settings to keep. */
export interface Probe {
  readonly report: LocalServerReport;
  readonly ready?: { readonly user: string; readonly psql: string };
}

/** Looks for the server on this computer and checks whether local projects can be made there. */
export async function probeLocalServer(options: {
  readonly platform: Platform;
  readonly env: NodeJS.ProcessEnv;
  readonly account: string;
  readonly input: LocalServerInput;
}): Promise<Probe> {
  const { platform, input } = options;
  const programs = await findPsql(platform, options.env);
  let asked: LocalServerReport | undefined;
  for (const user of loginsFor(platform, options.account, input)) {
    const client = new pg.Client({
      host: "localhost",
      port: input.port,
      user,
      database: "postgres",
      ...(input.password === undefined ? {} : { password: input.password }),
      connectionTimeoutMillis: SIGN_IN_MILLIS,
    });
    try {
      await client.connect();
    } catch (error) {
      const failure = connectFailure(error);
      if (failure === "refused") {
        const installed = programs !== undefined && programs.install !== "client";
        return {
          report: installed
            ? { state: "not-running", install: programs.install, psql: programs.psql }
            : { state: "not-installed" },
        };
      }
      if (failure === "password") {
        // When every account wants one, ask for the installers' account's.
        if (asked === undefined || user === "postgres") {
          asked = { state: "needs-password", user, wrong: input.password !== undefined };
        }
        continue;
      }
      if (failure === "no-role") continue;
      const reason = failure === "no-answer" ? noAnswer(platform) : failureMessage(error);
      return { report: { state: "unsuitable", reason } };
    }
    try {
      const facts = await readServerFacts(client);
      const suits = localServerSuits(facts);
      if (!suits.ok) {
        return {
          report: {
            state: "unsuitable",
            reason: suits.error,
            ...(facts.postgis === undefined ? { missing: "postgis" as const } : {}),
          },
        };
      }
      if (programs === undefined) {
        return {
          report: {
            state: "unsuitable",
            reason: "PostgreSQL is running, but psql, its command-line client, was not found",
            missing: "psql",
          },
        };
      }
      return {
        report: { state: "ready", version: facts.version, postgis: suits.value, user },
        ready: { user, psql: programs.psql },
      };
    } finally {
      await client.end();
    }
  }
  return {
    report: asked ?? {
      state: "unsuitable",
      reason: "PostgreSQL is running, but none of the usual accounts exists: give the user name",
    },
  };
}
