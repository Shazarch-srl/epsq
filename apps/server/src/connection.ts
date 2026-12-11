/**
 * Opening a database: the checks the server makes at start, and the report the connection check
 * gives before anything opens (roadmap R12). One function decides both, so a database the check
 * accepts is one the server starts on.
 */
import { err, ok, type Result } from "@epsq/core";
import {
  type Access,
  type DatabaseCrs,
  databaseCrs,
  loadRegistry,
  openableCityDb,
  probeAccess,
  type Queryable,
  readDatabaseFacts,
} from "@epsq/db";
import type { Registry } from "@epsq/schema";
import { NO_PROFILE, type Profile, parseProfile } from "@epsq/validation";

/** A database EPSq can work on, with what the server reads from it at start. */
export interface OpenedDatabase {
  /** The 3DCityDB version. */
  readonly citydb: string;
  readonly registry: Registry;
  /** The project's completeness profile, checked against the registry (ADR-0013). */
  readonly profile: Profile;
  readonly access: Access;
  readonly crs: DatabaseCrs;
  /** The session is encrypted with TLS. */
  readonly encrypted: boolean;
}

/**
 * Reads and checks a database for EPSq: returns what the server needs, or why it cannot open it.
 * `profile` is the profile file's parsed JSON, when the project has one. Only reads.
 */
export async function openDatabase(
  db: Queryable,
  options: { readonly profile?: unknown },
): Promise<Result<OpenedDatabase, string>> {
  const facts = await readDatabaseFacts(db);
  const citydb = openableCityDb(facts);
  if (!citydb.ok) return citydb;
  const registry = await loadRegistry(db);
  let profile = NO_PROFILE;
  if (options.profile !== undefined) {
    // A profile that does not fit the database would check the wrong things.
    const parsed = parseProfile(options.profile, registry);
    if (!parsed.ok)
      return err(`the profile does not fit the database:\n${parsed.error.join("\n")}`);
    profile = parsed.value;
  }
  return ok({
    citydb: citydb.value,
    registry,
    profile,
    access: await probeAccess(db),
    crs: await databaseCrs(db),
    encrypted: facts.encrypted,
  });
}

/** What the connection check says about a candidate database, as JSON for the desktop. */
export type ConnectionReport =
  | { readonly state: "unavailable" | "incompatible"; readonly reason: string }
  | {
      readonly state: "read-only" | "ready";
      /** Why editing is off; absent when ready. */
      readonly reason?: string;
      readonly role: string;
      readonly citydb: string;
      readonly srid: number;
      /** `title (id@version)`. */
      readonly profile: string;
      readonly ledger: boolean;
      readonly encrypted: boolean;
    };

/** The report for a database that was reached: incompatible, read-only or ready. */
export function reportOf(opened: Result<OpenedDatabase, string>): ConnectionReport {
  if (!opened.ok) return { state: "incompatible", reason: opened.error };
  const { access, profile, crs } = opened.value;
  return {
    state: access.edit ? "ready" : "read-only",
    ...(access.reason === undefined ? {} : { reason: access.reason }),
    role: access.role,
    citydb: opened.value.citydb,
    srid: crs.srid,
    profile: `${profile.title} (${profile.id}@${profile.version})`,
    ledger: access.ledger,
    encrypted: opened.value.encrypted,
  };
}
