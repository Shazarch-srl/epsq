/**
 * What the start screen does to saved projects besides opening them (roadmap R12): keeping a new
 * one, its settings, removing one, and the backup and restore of local projects.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { basename } from "node:path";
import { err, ok, type Result } from "@epsq/core";
import { failureMessage, type PreparationFailure } from "@epsq/db";
import type {
  BackupChoice,
  BackupOutcome,
  ConnectionInput,
  ConnectionReport,
  Outcome,
} from "../../web/src/desktop-types.ts";
import {
  backupFileOf,
  connectionInputOf,
  projectIdOf,
  projectNamesOf,
  record,
} from "./bridge-input.ts";
import type { LocalInstance, StartingModel } from "./local-instance.ts";
import type { LocalState } from "./local-state.ts";
import type { ProjectOpener } from "./open-project.ts";
import type { ProjectStore } from "./project-store.ts";
import {
  connectionEnv,
  type LocalProject,
  localProject,
  type SavedConnection,
  type SavedProject,
  savedConnection,
} from "./projects.ts";
import { runConnectionCheck } from "./server-process.ts";

/** The file dialogs a backup and a restore ask the person through. */
export interface BackupFiles {
  /** Where to write a backup, suggesting `name`; undefined when the person cancels. */
  readonly saveBackup: (name: string) => Promise<string | undefined>;
  /** Which backup to restore; undefined when the person cancels. */
  readonly openBackup: () => Promise<string | undefined>;
}

/** What the actions work with. */
export interface ActionDeps {
  readonly store: Pick<
    ProjectStore,
    | "projects"
    | "saveProjects"
    | "password"
    | "savePassword"
    | "forgetPassword"
    | "canKeepPasswords"
  >;
  readonly opener: Pick<ProjectOpener, "open" | "current">;
  /** The local server, as the guided setup kept it. */
  readonly localState: () => Promise<LocalState>;
  /** The connection check's script. */
  readonly checkEntry: string;
  readonly files: BackupFiles;
  readonly now: () => Date;
}

/** The read-only check of a connection, as the server would run it at start. */
export function checkConnection(
  deps: Pick<ActionDeps, "checkEntry">,
  input: ConnectionInput,
): Promise<ConnectionReport> {
  return runConnectionCheck({ entry: deps.checkEntry, env: connectionEnv(input) });
}

/** Saves a new project and its password, then opens it. */
export async function keepAndOpen(
  deps: Pick<ActionDeps, "store" | "opener">,
  project: SavedProject,
  password: string,
): Promise<Outcome> {
  const saved = await deps.store.projects();
  if (!saved.ok) return { ok: false, error: saved.error };
  const sealed = await deps.store.savePassword(project.id, password);
  if (!sealed.ok) return { ok: false, error: `The project was not saved: ${sealed.error}.` };
  await deps.store.saveProjects([...saved.value, project]);
  return deps.opener.open(project);
}

/**
 * The local server, running and ready for a new project whose password can be kept, or why it
 * is not. Asked first: a database whose password cannot be kept could never be opened again.
 */
export async function readyInstance(
  deps: Pick<ActionDeps, "store" | "localState">,
): Promise<Result<LocalInstance, string>> {
  const local = await deps.localState();
  if (local.state === "unavailable") return err(`${local.reason}.`);
  if (local.state === "setup") return err("Set up the local server first.");
  const keychain = await deps.store.canKeepPasswords();
  if (!keychain.ok) return err(`The project was not made: ${keychain.error}.`);
  const answers = await local.instance.answers();
  return answers.ok ? ok(local.instance) : err(`The project was not made: ${answers.error}`);
}

/** Prepares a new local project, empty or holding `model`, saves it and opens it. */
export async function prepareAndOpen(
  deps: Pick<ActionDeps, "store" | "opener">,
  instance: LocalInstance,
  project: LocalProject,
  model?: StartingModel,
): Promise<Outcome> {
  const password = newPassword();
  const prepared = await instance.prepare(project, password, model);
  if (!prepared.ok) return { ok: false, error: failureOf(prepared.error) };
  return keepAndOpen(deps, project, password);
}

/** The password of a new project's worker role. */
const newPassword = () => randomBytes(24).toString("base64url");

const failureOf = ({ step, message }: PreparationFailure) => `Could not ${step}: ${message}`;

/** The saved project the page names, or why there is none. */
async function savedProject(
  deps: Pick<ActionDeps, "store">,
  input: unknown,
): Promise<Result<{ readonly list: SavedProject[]; readonly project: SavedProject }, string>> {
  const id = projectIdOf(input);
  if (!id.ok) return id;
  const saved = await deps.store.projects();
  if (!saved.ok) return saved;
  const project = saved.value.find((p) => p.id === id.value);
  return project === undefined
    ? err("This project is no longer saved.")
    : ok({ list: saved.value, project });
}

/** The local server that holds the saved local projects, running, or why it cannot be used. */
async function projectsInstance(
  deps: Pick<ActionDeps, "localState">,
): Promise<Result<LocalInstance, string>> {
  const local = await deps.localState();
  if (local.state !== "ready") return err("The local server is not set up on this computer.");
  const answers = await local.instance.answers();
  return answers.ok ? ok(local.instance) : answers;
}

/** Writes a local project to a backup file the person chooses. */
export async function backupProject(deps: ActionDeps, id: unknown): Promise<BackupOutcome> {
  const found = await savedProject(deps, id);
  if (!found.ok) return { state: "failed", error: found.error };
  const { project } = found.value;
  if (project.kind !== "local") {
    return { state: "failed", error: "Only local projects are backed up by EPSq." };
  }
  const instance = await projectsInstance(deps);
  if (!instance.ok) return { state: "failed", error: instance.error };
  const file = await deps.files.saveBackup(backupName(project, deps.now()));
  if (file === undefined) return { state: "cancelled" };
  try {
    await instance.value.backup(project, file);
    return { state: "saved", file };
  } catch (error) {
    return { state: "failed", error: `The backup was not written: ${failureMessage(error)}` };
  }
}

/** A backup's file name: the project's name, without characters file systems refuse, and the day. */
export function backupName(project: LocalProject, now: Date): string {
  const name = project.name.replace(/[\\/:*?"<>|]/g, "-");
  return `${name} ${now.toISOString().slice(0, 10)}.backup`;
}

/** The backup the person chooses, with the project name its file suggests. */
export async function chooseBackup(deps: ActionDeps): Promise<BackupChoice | undefined> {
  const file = await deps.files.openBackup();
  if (file === undefined) return undefined;
  const name = basename(file)
    .replace(/\.backup$/i, "")
    .replace(/ \d{4}-\d{2}-\d{2}$/, "");
  return { file, name };
}

/** Restores a backup as a new local project, saves it and opens it. */
export async function restoreBackup(deps: ActionDeps, input: unknown): Promise<Outcome> {
  const instance = await readyInstance(deps);
  if (!instance.ok) return instance;
  const names = projectNamesOf(input);
  if (!names.ok) return names;
  const file = backupFileOf(input);
  if (!file.ok) return file;
  // The CRS is the backup's, read once it is restored.
  const project = localProject(randomUUID(), { ...names.value, srid: 0 });
  const password = newPassword();
  const restored = await instance.value.restore(project, password, file.value);
  if (!restored.ok) return { ok: false, error: failureOf(restored.error) };
  return keepAndOpen(deps, { ...project, srid: restored.value }, password);
}

/**
 * Saves a project's settings: its name and approver and, for a connection, its details and a
 * new password ("" keeps the saved one). Changed details are checked as a new connection is.
 */
export async function saveSettings(deps: ActionDeps, input: unknown): Promise<Outcome> {
  const fields = record(input);
  const found = await savedProject(deps, fields.id);
  if (!found.ok) return found;
  const names = projectNamesOf(input);
  if (!names.ok) return names;
  const { list, project } = found.value;
  const updated =
    project.kind === "local"
      ? ok({ ...project, ...names.value })
      : await connectionSettings(deps, project, { ...record(fields.connection), ...names.value });
  if (!updated.ok) return updated;
  await deps.store.saveProjects(list.map((p) => (p.id === project.id ? updated.value : p)));
  return { ok: true };
}

/** A connection with its new settings, its new password kept; or why they cannot be saved. */
async function connectionSettings(
  deps: ActionDeps,
  project: SavedConnection,
  fields: Record<string, unknown>,
): Promise<Result<SavedConnection, string>> {
  const given = connectionInputOf(fields);
  if (!given.ok) return given;
  const changedPassword = given.value.password !== "";
  const stored = changedPassword ? undefined : await deps.store.password(project.id);
  if (stored !== undefined && !stored.ok) {
    return err(`The saved password cannot be read: ${stored.error}.`);
  }
  const connection = { ...given.value, password: stored?.value ?? given.value.password };
  const moved = (["host", "port", "database", "user"] as const).some(
    (key) => connection[key] !== project[key],
  );
  if (moved || changedPassword) {
    const report = await checkConnection(deps, connection);
    if (report.state === "unavailable" || report.state === "incompatible") {
      return err(report.reason);
    }
  }
  if (changedPassword) {
    const sealed = await deps.store.savePassword(project.id, connection.password);
    if (!sealed.ok) return err(`The password was not saved: ${sealed.error}.`);
  }
  const lastOpened = project.lastOpened === undefined ? {} : { lastOpened: project.lastOpened };
  return ok({ ...savedConnection(project.id, connection), ...lastOpened });
}

/**
 * Removes a saved project and its password from the list. A local project's database goes with
 * it, model and history, for good: nothing could open it again. A connection's is not touched.
 */
export async function removeProject(deps: ActionDeps, id: unknown): Promise<Outcome> {
  const found = await savedProject(deps, id);
  if (!found.ok) return found;
  const { project } = found.value;
  if (deps.opener.current()?.project.id === project.id) {
    return { ok: false, error: `${project.name} is open: open another project first.` };
  }
  if (project.kind === "local") {
    const instance = await projectsInstance(deps);
    if (!instance.ok) return instance;
    try {
      await instance.value.delete(project);
    } catch (error) {
      return { ok: false, error: `${project.name} was not deleted: ${failureMessage(error)}` };
    }
  }
  // Read again: the list may have changed while the database was being deleted.
  const saved = await deps.store.projects();
  if (!saved.ok) return saved;
  await deps.store.saveProjects(saved.value.filter((p) => p.id !== project.id));
  await deps.store.forgetPassword(project.id);
  return { ok: true };
}
