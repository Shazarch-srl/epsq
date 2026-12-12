/**
 * The projects the start screen lists (roadmap R12): local projects, each a database of the
 * local server (the PostgreSQL on this computer), and saved connections to databases managed elsewhere. The list holds no
 * secret: passwords are kept apart, encrypted by the system keychain (`project-store.ts`).
 */
import { err, ok, type Result } from "@epsq/core";
import type { ConnectionInput, ProjectSummary } from "../../web/src/desktop-types.ts";

interface SavedCommon {
  /** Also the host of the project's origin, `epsq://<id>/`, so each keeps its own view. */
  readonly id: string;
  readonly name: string;
  /** The name recorded for this project's approvals (ADR-0031). */
  readonly person: string;
  /** When it was last opened (ISO 8601); absent until it is. */
  readonly lastOpened?: string;
}

/** A local project: a database of the local server, worked on through its worker role. */
export interface LocalProject extends SavedCommon {
  readonly kind: "local";
  readonly database: string;
  readonly srid: number;
  /** The login role daily work uses; its password is a secret. */
  readonly role: string;
  /** Set on the example EPSq ships (ADR-0033): its server then names its guide and steps. */
  readonly example?: {
    /** Whether its code lists were registered: only then can its profile name them. */
    readonly codeLists: boolean;
  };
}

/** A connection to a 3DCityDB managed elsewhere; its password is a secret. */
export interface SavedConnection extends SavedCommon {
  readonly kind: "connection";
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
}

export type SavedProject = LocalProject | SavedConnection;

/** Where the local server listens. */
export interface InstanceAddress {
  readonly host: string;
  readonly port: number;
}

/** Reads the saved list, or says why it cannot. */
export function parseProjects(text: string): Result<SavedProject[], string> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return err(error instanceof Error ? error.message : String(error));
  }
  if (!Array.isArray(value) || !value.every(isSavedProject)) {
    return err("it is not a list of projects");
  }
  return ok(value);
}

function isSavedProject(value: unknown): value is SavedProject {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  const text = (key: string) => typeof v[key] === "string" && v[key] !== "";
  const common =
    text("id") &&
    text("name") &&
    text("person") &&
    (v.lastOpened === undefined || text("lastOpened"));
  if (!common || !text("database")) return false;
  if (v.kind === "local") {
    return Number.isInteger(v.srid) && text("role") && (v.example === undefined || isExample(v));
  }
  return v.kind === "connection" && text("host") && Number.isInteger(v.port) && text("user");
}

const isExample = (v: Record<string, unknown>) =>
  typeof v.example === "object" &&
  v.example !== null &&
  typeof (v.example as Record<string, unknown>).codeLists === "boolean";

/** Whether `host` is this machine: there TLS is not required. */
export function isLoopback(host: string): boolean {
  return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host.trim().toLowerCase());
}

/**
 * The libpq variables a server or a check reaches a database with. A host elsewhere needs TLS
 * with a certificate that matches it (`verify-full`).
 */
export function connectionEnv(target: {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
  readonly password: string;
}): Record<string, string> {
  return {
    // An IPv6 address in brackets, as in a URL, is not a host PostgreSQL clients can look up.
    PGHOST: target.host.replace(/^\[(.*)\]$/, "$1"),
    PGPORT: String(target.port),
    PGDATABASE: target.database,
    PGUSER: target.user,
    PGPASSWORD: target.password,
    ...(isLoopback(target.host) ? {} : { PGSSLMODE: "verify-full" }),
  };
}

/** The libpq variables of a saved project, given its password and the local instance. */
export function projectEnv(
  project: SavedProject,
  password: string,
  instance: InstanceAddress | undefined,
): Result<Record<string, string>, string> {
  if (project.kind === "connection") return ok(connectionEnv({ ...project, password }));
  if (instance === undefined) {
    return err("the local server is not set up on this computer: set it up from New local project");
  }
  return ok(
    connectionEnv({ ...instance, database: project.database, user: project.role, password }),
  );
}

/** A saved connection made from what the person entered. */
export function savedConnection(id: string, input: ConnectionInput): SavedConnection {
  return {
    id,
    kind: "connection",
    name: input.name.trim(),
    person: input.person.trim(),
    host: input.host.trim(),
    port: input.port,
    database: input.database.trim(),
    user: input.user.trim(),
  };
}

/**
 * A new local project's names in the instance, from its id: databases and roles take
 * identifiers, not the person's free-form project name.
 */
export function localProject(
  id: string,
  input: { readonly name: string; readonly srid: number; readonly person: string },
): LocalProject {
  const key = id.replaceAll("-", "").slice(0, 12);
  return {
    id,
    kind: "local",
    name: input.name.trim(),
    person: input.person.trim(),
    database: `epsq_${key}`,
    srid: input.srid,
    role: `epsq_${key}_worker`,
  };
}

/** The list with `id` marked as opened at `now`, the most recently opened first. */
export function markOpened(
  projects: readonly SavedProject[],
  id: string,
  now: Date,
): SavedProject[] {
  return projects
    .map((p) => (p.id === id ? { ...p, lastOpened: now.toISOString() } : p))
    .sort((a, b) => (b.lastOpened ?? "").localeCompare(a.lastOpened ?? ""));
}

/** What the start screen shows of a project: no secret, no detail it does not need. */
export function summaryOf(project: SavedProject): ProjectSummary {
  return {
    id: project.id,
    kind: project.kind,
    name: project.name,
    where:
      project.kind === "local"
        ? `Local project · EPSG:${project.srid}`
        : `${project.database} on ${project.host}${project.port === 5432 ? "" : `:${project.port}`}`,
    person: project.person,
    ...(project.lastOpened === undefined ? {} : { lastOpened: project.lastOpened }),
    ...(project.kind === "connection"
      ? {
          connection: {
            host: project.host,
            port: project.port,
            database: project.database,
            user: project.user,
          },
        }
      : {}),
  };
}
