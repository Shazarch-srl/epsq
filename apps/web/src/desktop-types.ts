/**
 * What EPSq Desktop's shell offers its start screen (ADR-0030, roadmap R12), as
 * `window.epsqDesktop`. The shell implements it (`apps/desktop/src/bridge.ts`); no secret
 * crosses it back to the page.
 */

/** A project or saved connection, as the start screen lists it. */
export interface ProjectSummary {
  readonly id: string;
  readonly kind: "local" | "connection";
  readonly name: string;
  /** Where it is: `Local project · EPSG:25833`, or `berlin on db.example.org`. */
  readonly where: string;
  /** The name recorded for approvals. */
  readonly person: string;
  /** When it was last opened (ISO 8601); absent until it is. */
  readonly lastOpened?: string;
}

/** What the start screen opens on. */
export interface StartState {
  readonly projects: readonly ProjectSummary[];
  /** The project open in the editor, which stays open until another one opens. */
  readonly open?: ProjectSummary;
  /** Why the saved list could not be read; the list is then empty. */
  readonly listProblem?: string;
  /**
   * Whether new local projects can be made: the local server is set up, or needs its guided
   * setup first, or this build cannot make them, and why.
   */
  readonly local:
    | { readonly state: "ready" | "setup" }
    | { readonly state: "unavailable"; readonly reason: string };
  /** The full name of the computer's account: the default name for approvals. */
  readonly accountName: string;
  /** The operating system, for the setup's steps. */
  readonly platform: Platform;
}

export type Platform = "darwin" | "win32" | "linux";

/** Which installer put PostgreSQL's programs on this computer; `client` is `psql` alone. */
export type InstallKind = "postgres-app" | "edb" | "homebrew" | "system" | "client";

/** Where to look for the local server, and how to sign in; the usual accounts when absent. */
export interface LocalServerInput {
  readonly port: number;
  readonly user?: string;
  readonly password?: string;
}

/** What the guided setup found on this computer (ADR-0030). */
export type LocalServerReport =
  /** No server answers and no installation was found. */
  | { readonly state: "not-installed" }
  /** PostgreSQL is installed but no server answers: it needs starting. */
  | { readonly state: "not-running"; readonly install: InstallKind; readonly psql: string }
  /** The server asks `user` for a password, or the one given was wrong. */
  | { readonly state: "needs-password"; readonly user: string; readonly wrong: boolean }
  /** Local projects cannot be made there yet, and why; `missing` names what to install. */
  | {
      readonly state: "unsuitable";
      readonly reason: string;
      readonly missing?: "postgis" | "psql";
    }
  | {
      readonly state: "ready";
      readonly version: string;
      readonly postgis: string;
      readonly user: string;
    };

/** A CRS a new model can be made in. */
export interface CrsChoice {
  readonly srid: number;
  readonly name: string;
}

/** A connection to a 3DCityDB managed elsewhere, as entered. */
export interface ConnectionInput {
  readonly name: string;
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
  readonly password: string;
  /** The name recorded for approvals made through this connection (ADR-0031). */
  readonly person: string;
}

/** The connection check's answer (`apps/server/src/connection.ts`). */
export type ConnectionReport =
  | { readonly state: "unavailable" | "incompatible"; readonly reason: string }
  | {
      readonly state: "read-only" | "ready";
      readonly reason?: string;
      readonly role: string;
      readonly citydb: string;
      readonly srid: number;
      readonly profile: string;
      readonly ledger: boolean;
      readonly encrypted: boolean;
    };

/** An action's outcome: done, or why not, in words for the person. */
export type Outcome =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly error: string;
    };

/** The shell's side of the start screen. */
export interface DesktopBridge {
  start(): Promise<StartState>;
  searchCrs(text: string): Promise<readonly CrsChoice[]>;
  /** Looks for the local server and checks it, changing nothing. */
  checkLocalServer(input: LocalServerInput): Promise<LocalServerReport>;
  /** Checks the local server again and keeps it for local projects. */
  keepLocalServer(input: LocalServerInput): Promise<Outcome>;
  /** Prepares a local project, saves it and opens it. */
  createLocalProject(input: {
    readonly name: string;
    readonly srid: number;
    readonly person: string;
  }): Promise<Outcome>;
  /** Reads the database as the server would, writing nothing. */
  checkConnection(input: ConnectionInput): Promise<ConnectionReport>;
  /** Checks the connection again, saves it and opens it. */
  saveConnection(input: ConnectionInput): Promise<Outcome>;
  /** Opens a saved project; the one open stays open if this fails. */
  open(id: string): Promise<Outcome>;
}

declare global {
  interface Window {
    /** Present only in EPSq Desktop. */
    readonly epsqDesktop?: DesktopBridge;
  }
}
