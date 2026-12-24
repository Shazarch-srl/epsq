/**
 * The shell's side of the start screen (`DesktopBridge` in apps/web/src/desktop-types.ts),
 * answered over IPC. Only the start screen's origin may call it, and what it sends is checked
 * here: the page is not trusted with the shell's powers.
 */
import { randomUUID } from "node:crypto";
import { ok, type Result } from "@epsq/core";
import { failureMessage } from "@epsq/db";
import { type IpcMainInvokeEvent, ipcMain } from "electron";
import type {
  ConnectionReport,
  CrsChoice,
  LocalServerInput,
  LocalServerReport,
  Outcome,
  Platform,
  SettingsState,
  StartState,
} from "../../web/src/desktop-types.ts";
import { START_ORIGIN } from "./app-origin.ts";
import { connectionInputOf, localServerInputOf, record, text } from "./bridge-input.ts";
import { createExample, type ExampleDeps } from "./example.ts";
import {
  forgetLanguageModel,
  type LanguageModelDeps,
  saveLanguageModel,
} from "./language-model.ts";
import { localInstance } from "./local-instance.ts";
import { probeLocalServer } from "./local-setup.ts";
import type { ProjectOpener } from "./open-project.ts";
import {
  type ActionDeps,
  backupProject,
  checkConnection,
  chooseBackup,
  keepAndOpen,
  prepareAndOpen,
  readyInstance,
  removeProject,
  restoreBackup,
  saveSettings,
} from "./project-actions.ts";
import type { ProjectStore } from "./project-store.ts";
import { localProject, savedConnection, summaryOf } from "./projects.ts";

/** What the bridge works with. */
export interface BridgeDeps extends ActionDeps, ExampleDeps, LanguageModelDeps {
  readonly store: ProjectStore;
  readonly opener: ProjectOpener;
  readonly accountName: () => Promise<string>;
  /** The computer account's login, the role Postgres.app makes for it. */
  readonly login: string;
  readonly platform: Platform;
  /** The folder of the 3DCityDB setup scripts this build ships. */
  readonly scripts: string;
  /** Where the setup looks for programs (`ProgramFiles` on Windows). */
  readonly env: NodeJS.ProcessEnv;
}

/** Answers the start screen's calls. */
export function serveBridge(deps: BridgeDeps): void {
  const handle = <T>(channel: string, answer: (input: unknown) => Promise<T>) =>
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, input: unknown) => {
      if (!event.senderFrame?.url.startsWith(`${START_ORIGIN}/`)) {
        throw new Error(`${channel} is answered only to the shell's pages`);
      }
      return answer(input);
    });

  handle("start", () => startState(deps));
  handle("search-crs", async (text): Promise<Result<readonly CrsChoice[], string>> => {
    const local = await deps.localState();
    return local.state === "ready" && typeof text === "string"
      ? local.instance.searchCrs(text)
      : ok([]);
  });
  handle("check-local-server", async (input): Promise<LocalServerReport> => {
    const server = localServerInputOf(input);
    if (!server.ok) return { state: "unsuitable", reason: server.error };
    return (await probe(deps, server.value)).report;
  });
  handle("keep-local-server", (input) => keepLocalServer(deps, input));
  handle("create-local-project", (input) => createLocalProject(deps, input));
  handle("create-example", (input) => createExample(deps, input));
  handle("check-connection", async (input): Promise<ConnectionReport> => {
    const connection = connectionInputOf(input);
    if (!connection.ok) return { state: "unavailable", reason: connection.error };
    return checkConnection(deps, connection.value);
  });
  handle("save-connection", (input) => saveConnection(deps, input));
  handle("backup-project", (id) => backupProject(deps, id));
  handle("choose-backup", () => chooseBackup(deps));
  handle("restore-backup", (input) => restoreBackup(deps, input));
  handle("save-settings", (input) => saveSettings(deps, input));
  handle("remove-project", (id) => removeProject(deps, id));
  handle("settings", () => settingsState(deps));
  handle("save-language-model", (input) => saveLanguageModel(deps, input));
  handle("forget-language-model", () => forgetLanguageModel(deps));
  handle("open", async (id): Promise<Outcome> => {
    const saved = await deps.store.projects();
    if (!saved.ok) return { ok: false, error: saved.error };
    const project = saved.value.find((p) => p.id === id);
    if (project === undefined) return { ok: false, error: "This project is no longer saved." };
    return deps.opener.open(project);
  });
}

/** The person's settings, as the Settings window shows them: never the key. */
async function settingsState(deps: BridgeDeps): Promise<SettingsState> {
  const model = await deps.store.languageModel();
  if (!model.ok) return { languageModelProblem: model.error };
  return model.value === undefined ? {} : { languageModel: model.value.model };
}

async function startState(deps: BridgeDeps): Promise<StartState> {
  const saved = await deps.store.projects();
  const running = deps.opener.current()?.project;
  // Named as saved now: its settings may have changed since it opened.
  const open = (saved.ok ? saved.value.find((p) => p.id === running?.id) : undefined) ?? running;
  return {
    projects: saved.ok ? saved.value.map(summaryOf) : [],
    ...(saved.ok ? {} : { listProblem: saved.error }),
    ...(open === undefined ? {} : { open: summaryOf(open) }),
    local: await localSummary(deps),
    example: deps.example !== undefined,
    accountName: await deps.accountName(),
    platform: deps.platform,
  };
}

async function localSummary(deps: BridgeDeps): Promise<StartState["local"]> {
  const local = await deps.localState();
  return local.state === "unavailable" ? local : { state: local.state };
}

const probe = (deps: BridgeDeps, input: LocalServerInput) =>
  probeLocalServer({ platform: deps.platform, env: deps.env, account: deps.login, input });

async function keepLocalServer(deps: BridgeDeps, input: unknown): Promise<Outcome> {
  const server = localServerInputOf(input);
  if (!server.ok) return { ok: false, error: server.error };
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
    await localInstance({ config, password, scripts: deps.scripts }).prepareCatalog();
  } catch (error) {
    return { ok: false, error: `Could not prepare the CRS catalog: ${failureMessage(error)}` };
  }
  const kept = await deps.store.saveLocalServer(config, password);
  return kept.ok ? { ok: true } : { ok: false, error: `${kept.error}.` };
}

async function createLocalProject(deps: BridgeDeps, input: unknown): Promise<Outcome> {
  const instance = await readyInstance(deps);
  if (!instance.ok) return instance;
  const fields = record(input);
  const name = text(fields.name);
  const person = text(fields.person);
  const srid = fields.srid;
  if (name === "" || person === "" || typeof srid !== "number" || !Number.isInteger(srid)) {
    return { ok: false, error: "A project needs a name, a CRS and the name used for approvals." };
  }
  const project = localProject(randomUUID(), { name, person, srid });
  return prepareAndOpen(deps, instance.value, project);
}

async function saveConnection(deps: BridgeDeps, input: unknown): Promise<Outcome> {
  const connection = connectionInputOf(input);
  if (!connection.ok) return { ok: false, error: connection.error };
  // Checked again: what was checked before may have changed since.
  const report = await checkConnection(deps, connection.value);
  if (report.state === "unavailable" || report.state === "incompatible") {
    return { ok: false, error: report.reason };
  }
  return keepAndOpen(
    deps,
    savedConnection(randomUUID(), connection.value),
    connection.value.password,
  );
}
