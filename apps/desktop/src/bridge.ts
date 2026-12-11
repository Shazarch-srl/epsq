/**
 * The shell's side of the start screen (`DesktopBridge` in apps/web/src/desktop-types.ts),
 * answered over IPC. Only the start screen's origin may call it, and what it sends is checked
 * here: the page is not trusted with the shell's powers.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { err, ok, type Result } from "@epsq/core";
import { type IpcMainInvokeEvent, ipcMain } from "electron";
import type {
  ConnectionInput,
  ConnectionReport,
  CrsChoice,
  Outcome,
  StartState,
} from "../../web/src/desktop-types.ts";
import { START_ORIGIN } from "./app-origin.ts";
import type { LocalInstance } from "./local-instance.ts";
import type { ProjectOpener } from "./open-project.ts";
import type { ProjectStore } from "./project-store.ts";
import {
  connectionEnv,
  localProject,
  type SavedProject,
  savedConnection,
  summaryOf,
} from "./projects.ts";
import { runConnectionCheck } from "./server-process.ts";

/** What the bridge works with. */
export interface BridgeDeps {
  readonly store: ProjectStore;
  readonly opener: ProjectOpener;
  readonly instance: Result<LocalInstance, string>;
  /** The connection check's script. */
  readonly checkEntry: string;
  readonly accountName: () => Promise<string>;
}

/** Answers the start screen's calls. */
export function serveBridge(deps: BridgeDeps): void {
  const handle = <T>(channel: string, answer: (input: unknown) => Promise<T>) =>
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, input: unknown) => {
      if (!event.senderFrame?.url.startsWith(`${START_ORIGIN}/`)) {
        throw new Error(`${channel} is answered only to the start screen`);
      }
      return answer(input);
    });

  handle("start", () => startState(deps));
  handle(
    "search-crs",
    async (text): Promise<readonly CrsChoice[]> =>
      deps.instance.ok && typeof text === "string" ? deps.instance.value.searchCrs(text) : [],
  );
  handle("create-local-project", (input) => createLocalProject(deps, input));
  handle("check-connection", async (input): Promise<ConnectionReport> => {
    const connection = connectionInputOf(input);
    if (!connection.ok) return { state: "unavailable", reason: connection.error };
    return check(deps, connection.value);
  });
  handle("save-connection", (input) => saveConnection(deps, input));
  handle("open", async (id): Promise<Outcome> => {
    const saved = await deps.store.projects();
    if (!saved.ok) return { ok: false, error: saved.error };
    const project = saved.value.find((p) => p.id === id);
    if (project === undefined) return { ok: false, error: "This project is no longer saved." };
    return deps.opener.open(project);
  });
}

async function startState(deps: BridgeDeps): Promise<StartState> {
  const saved = await deps.store.projects();
  const open = deps.opener.current()?.project;
  return {
    projects: saved.ok ? saved.value.map(summaryOf) : [],
    ...(saved.ok ? {} : { listProblem: saved.error }),
    ...(open === undefined ? {} : { open: summaryOf(open) }),
    local: deps.instance.ok
      ? { available: true }
      : { available: false, reason: deps.instance.error },
    accountName: await deps.accountName(),
  };
}

async function check(deps: BridgeDeps, input: ConnectionInput): Promise<ConnectionReport> {
  return runConnectionCheck({ entry: deps.checkEntry, env: connectionEnv(input) });
}

async function createLocalProject(deps: BridgeDeps, input: unknown): Promise<Outcome> {
  if (!deps.instance.ok) return { ok: false, error: `${deps.instance.error}.` };
  const fields = record(input);
  const name = text(fields.name);
  const person = text(fields.person);
  const srid = fields.srid;
  if (name === "" || person === "" || typeof srid !== "number" || !Number.isInteger(srid)) {
    return { ok: false, error: "A project needs a name, a CRS and the name used for approvals." };
  }
  // Checked first: a database whose password cannot be kept could never be opened again.
  const keychain = await deps.store.canKeepPasswords();
  if (!keychain.ok) return { ok: false, error: `The project was not made: ${keychain.error}.` };
  const project = localProject(randomUUID(), { name, person, srid });
  const password = randomBytes(24).toString("base64url");
  const prepared = await deps.instance.value.prepare(project, password);
  if (!prepared.ok) {
    const { step, message } = prepared.error;
    return { ok: false, error: `Could not ${step}: ${message}` };
  }
  return keepAndOpen(deps, project, password);
}

async function saveConnection(deps: BridgeDeps, input: unknown): Promise<Outcome> {
  const connection = connectionInputOf(input);
  if (!connection.ok) return { ok: false, error: connection.error };
  // Checked again: what was checked before may have changed since.
  const report = await check(deps, connection.value);
  if (report.state === "unavailable" || report.state === "incompatible") {
    return { ok: false, error: report.reason };
  }
  return keepAndOpen(
    deps,
    savedConnection(randomUUID(), connection.value),
    connection.value.password,
  );
}

/** Saves a new project and its password, then opens it. */
async function keepAndOpen(
  deps: BridgeDeps,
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

/** A connection as the page sent it, or what is missing. */
function connectionInputOf(input: unknown): Result<ConnectionInput, string> {
  const fields = record(input);
  const port = fields.port;
  const connection = {
    name: text(fields.name),
    host: text(fields.host),
    port: typeof port === "number" ? port : Number.NaN,
    database: text(fields.database),
    user: text(fields.user),
    password: typeof fields.password === "string" ? fields.password : "",
    person: text(fields.person),
  };
  const missing: string[] = (
    [
      ["a name", connection.name],
      ["a host", connection.host],
      ["a database", connection.database],
      ["a user", connection.user],
      ["the name used for approvals", connection.person],
    ] as const
  )
    .filter(([, value]) => value === "")
    .map(([what]) => what);
  if (!Number.isInteger(connection.port) || connection.port < 1 || connection.port > 65535) {
    missing.push("a port from 1 to 65535");
  }
  return missing.length === 0 ? ok(connection) : err(`The connection needs ${missing.join(", ")}.`);
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
