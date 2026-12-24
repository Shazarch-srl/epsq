/**
 * What EPSq Desktop's shell offers its start screen (ADR-0030, roadmap R12), as
 * `window.epsqDesktop`. The shell implements it (`apps/desktop/src/bridge.ts`); no secret
 * crosses it back to the page.
 */
import type { Result } from "@epsq/core";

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
  /** A saved connection's details, for its settings; never its password. */
  readonly connection?: ConnectionDetails;
}

/** Where a saved connection reaches its database, and as whom. */
export interface ConnectionDetails {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
}

/** The person's language model, the same for every project; its key is never sent to the page. */
export interface LanguageModel {
  /** `anthropic`, `openai`, or the name a compatible server is recorded under. */
  readonly provider: string;
  /** The exact model id. */
  readonly model: string;
  /** Where a compatible server answers; absent for a provider with its own address. */
  readonly address?: string;
  /** Whether a key is kept for it. */
  readonly keyed: boolean;
}

/** The person's settings, the same for every project. */
export interface SettingsState {
  /** The language model "Ask EPSq" uses; absent until one is set up. */
  readonly languageModel?: LanguageModel;
  /** Why the saved language model cannot be used. */
  readonly languageModelProblem?: string;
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
  /** Whether this build ships the Berlin Mitte example (ADR-0033). */
  readonly example: boolean;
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

/** A project's settings as the person saves them. */
export interface SettingsInput {
  readonly id: string;
  readonly name: string;
  /** The name recorded for approvals (ADR-0031). */
  readonly person: string;
  /** For a connection: its details, and a new password or "" to keep the saved one. */
  readonly connection?: ConnectionDetails & { readonly password: string };
}

/** A backup's outcome: the file written, the person cancelling, or why it failed. */
export type BackupOutcome =
  | { readonly state: "saved"; readonly file: string }
  | { readonly state: "cancelled" }
  | { readonly state: "failed"; readonly error: string };

/** The backup file the person chose to restore, and the project name it suggests. */
export interface BackupChoice {
  readonly file: string;
  readonly name: string;
}

/** An action's outcome: done, or why not, in words for the person. */
export type Outcome =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly error: string;
    };

/** The shell's side of its own pages: the start screen and Settings. */
export interface DesktopBridge {
  start(): Promise<StartState>;
  /** The projected CRSs that match `text`, or why the local server cannot look them up. */
  searchCrs(text: string): Promise<Result<readonly CrsChoice[], string>>;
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
  /** Makes a local project that holds the Berlin Mitte example, saves it and opens it. */
  createExample(input: { readonly person: string }): Promise<Outcome>;
  /** Reads the database as the server would, writing nothing. */
  checkConnection(input: ConnectionInput): Promise<ConnectionReport>;
  /** Checks the connection again, saves it and opens it. */
  saveConnection(input: ConnectionInput): Promise<Outcome>;
  /** Opens a saved project; the one open stays open if this fails. */
  open(id: string): Promise<Outcome>;
  /** Saves a project's settings; changed connection details are checked first. */
  saveSettings(input: SettingsInput): Promise<Outcome>;
  /**
   * Removes a saved project and its password from the list. A local project's database is
   * deleted with it, for good; a connection's is left as it is.
   */
  removeProject(id: string): Promise<Outcome>;
  settings(): Promise<SettingsState>;
  /**
   * Asks the model for a word, saves it and gives it to the open project. An empty `key` keeps
   * the saved one while the provider and its address stay the same.
   */
  saveLanguageModel(
    input: Pick<LanguageModel, "provider" | "model" | "address"> & { readonly key: string },
  ): Promise<Outcome>;
  /** Removes the language model and its key. */
  forgetLanguageModel(): Promise<Outcome>;
  /** Writes a local project to a backup file the person chooses. */
  backupProject(id: string): Promise<BackupOutcome>;
  /** Asks the person for a backup to restore; undefined when they cancel. */
  chooseBackup(): Promise<BackupChoice | undefined>;
  /** Restores a backup as a new local project, saves it and opens it. */
  restoreBackup(input: {
    readonly file: string;
    readonly name: string;
    readonly person: string;
  }): Promise<Outcome>;
}

/** The Settings page: the shell shows it in a window of its own, beside the editor. */
export const SETTINGS_URL = "epsq://start/?settings";

/** The start screen, where another project opens; the one open stays open until it does. */
export const START_URL = "epsq://start/";

/** The start screen opening a saved project at once, as File › Open Recent asks. */
export const openProjectUrl = (id: string) => `${START_URL}?open=${encodeURIComponent(id)}`;

declare global {
  interface Window {
    /** Present only in EPSq Desktop. */
    readonly epsqDesktop?: DesktopBridge;
  }
}
