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
  LocalServerInput,
  LocalServerReport,
  Outcome,
  Platform,
  StartState,
} from "../../web/src/desktop-types.ts";
import { START_ORIGIN } from "./app-origin.ts";
import { type LocalInstance, localInstance } from "./local-instance.ts";
import { probeLocalServer } from "./local-setup.ts";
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
  /** The folder of 3DCityDB's setup scripts, or why this build has none. */
  readonly scripts: Result<string, string>;
  /** The connection check's script. */
  readonly checkEntry: string;
  readonly accountName: () => Promise<string>;
  /** The computer account's login, the role Postgres.app makes for it. */
  readonly login: string;
  readonly platform: Platform;
  /** Where the setup looks for programs (`ProgramFiles` on Windows). */
  readonly env: NodeJS.ProcessEnv;
}

/** Whether local projects can be made now: on the kept local server, after setup, or not. */
export type LocalState =
  | { readonly state: "ready"; readonly instance: LocalInstance }
  | { readonly state: "setup" }
  | { readonly state: "unavailable"; readonly reason: string };

/** The local server the guided setup kept, with this build's 3DCityDB scripts. */
export async function localState(deps: Pick<BridgeDeps, "store" | "scripts">): Promise<LocalState> {
  if (!deps.scripts.ok) return { state: "unavailable", reason: deps.scripts.error };
  const kept = await deps.store.localServer();
  if (!kept.ok) return { state: "unavailable", reason: kept.error };
  if (kept.value === undefined) return { state: "setup" };
  return {
    state: "ready",
    instance: localInstance({ ...kept.value, scripts: deps.scripts.value }),
  };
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
  handle("search-crs", async (text): Promise<readonly CrsChoice[]> => {
    const local = await localState(deps);
    return local.state === "ready" && typeof text === "string"
      ? local.instance.searchCrs(text)
      : [];
  });
  handle("check-local-server", async (input): Promise<LocalServerReport> => {
    const server = localServerInputOf(input);
    if (!server.ok) return { state: "unsuitable", reason: server.error };
    return (await probe(deps, server.value)).report;
  });
  handle("keep-local-server", (input) => keepLocalServer(deps, input));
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
    local: await localSummary(deps),
    accountName: await deps.accountName(),
    platform: deps.platform,
  };
}

async function localSummary(deps: BridgeDeps): Promise<StartState["local"]> {
  const local = await localState(deps);
  return local.state === "unavailable" ? local : { state: local.state };
}

const probe = (deps: BridgeDeps, input: LocalServerInput) =>
  probeLocalServer({ platform: deps.platform, env: deps.env, account: deps.login, input });

async function keepLocalServer(deps: BridgeDeps, input: unknown): Promise<Outcome> {
  const server = localServerInputOf(input);
  if (!server.ok) return { ok: false, error: server.error };
  if (!deps.scripts.ok) return { ok: false, error: `${deps.scripts.error}.` };
  // Checked again: the server may have stopped since the person saw it ready.
  const { report, ready } = await probe(deps, server.value);
  if (ready === undefined) {
    return {
      ok: false,
      error: report.state === "unsuitable" ? `${report.reason}.` : "The local server is not ready.",
    };
  }
  const config = { port: server.value.port, user: ready.user, psql: ready.psql };
  const password = server.value.password ?? "";
  const keychain = await deps.store.canKeepPasswords();
  if (!keychain.ok)
    return { ok: false, error: `The local server was not kept: ${keychain.error}.` };
  try {
    await localInstance({ config, password, scripts: deps.scripts.value }).prepareCatalog();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `Could not prepare the CRS catalog: ${reason}` };
  }
  const kept = await deps.store.saveLocalServer(config, password);
  return kept.ok ? { ok: true } : { ok: false, error: `${kept.error}.` };
}

async function check(deps: BridgeDeps, input: ConnectionInput): Promise<ConnectionReport> {
  return runConnectionCheck({ entry: deps.checkEntry, env: connectionEnv(input) });
}

async function createLocalProject(deps: BridgeDeps, input: unknown): Promise<Outcome> {
  const local = await localState(deps);
  if (local.state === "unavailable") return { ok: false, error: `${local.reason}.` };
  if (local.state === "setup") return { ok: false, error: "Set up the local server first." };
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
  const prepared = await local.instance.prepare(project, password);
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

/** Where to look for the local server, as the page sent it, or what is wrong with it. */
function localServerInputOf(input: unknown): Result<LocalServerInput, string> {
  const fields = record(input);
  const { port, user, password } = fields;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
    return err("The port must be a number from 1 to 65535.");
  }
  const named = text(user);
  return ok({
    port,
    ...(named === "" ? {} : { user: named }),
    ...(typeof password === "string" && password !== "" ? { password } : {}),
  });
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
