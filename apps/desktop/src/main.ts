/**
 * EPSq Desktop's main process (ADR-0030, roadmap R12). It opens on the start screen, where the
 * person makes a local project, connects to a 3DCityDB or reopens a saved one; the shell then
 * starts that project's server and shows the editor on the project's own origin.
 */
import { existsSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CITYDB_SCRIPTS } from "@epsq/db";
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  type MenuItemConstructorOptions,
  net,
  protocol,
  shell,
  type WebContents,
} from "electron";
import { openProjectUrl, SETTINGS_URL } from "../../web/src/desktop-types.ts";
import { accountName } from "./account.ts";
import { projectOrigin, routeOf, START_ORIGIN, type Web } from "./app-origin.ts";
import { serveBridge } from "./bridge.ts";
import { languageModelEnv, modelCheck } from "./language-model.ts";
import { localState } from "./local-state.ts";
import { projectOpener } from "./open-project.ts";
import type { BackupFiles } from "./project-actions.ts";
import { projectStore } from "./project-store.ts";
import { recentMenu } from "./recent-menu.ts";

/**
 * Whether this is the bundle an installer carries (scripts/bundle.ts), with the server and the
 * editor beside it, or the shell run from the repository's sources.
 */
const bundled = import.meta.url.endsWith(".mjs");
const here = (bundle: string, source: string) =>
  fileURLToPath(new URL(bundled ? bundle : source, import.meta.url));
const serverEntry = here("./server.mjs", "../../server/src/main.ts");
const checkEntry = here("./check-connection.mjs", "../../server/scripts/check-connection.ts");
const checkModelEntry = here("./check-model.mjs", "../../server/scripts/check-model.ts");
// `pnpm dev:desktop` names its Vite (scripts/dev.ts); an installed app never reads the variable.
const dev = bundled ? undefined : process.env.EPSQ_WEB_DEV;
const web: Web = dev === undefined ? { build: here("../web/", "../../web/dist/") } : { dev };
// The installers carry the example; a run from the repository has it once its rows are built.
const exampleDir = here("../example/", "../stage/example/");
const example = existsSync(join(exampleDir, "example.sql")) ? { example: exampleDir } : {};
const preload = fileURLToPath(new URL("./preload.cjs", import.meta.url));

// Before the app is ready: the scheme must be standard and secure for storage and fetch.
protocol.registerSchemesAsPrivileged([
  { scheme: "epsq", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

/** Where EPSq is published and its problems are reported. */
const REPOSITORY = "https://github.com/Shazarch-srl/epsq";

let window: BrowserWindow | undefined;
let settingsWindow: BrowserWindow | undefined;

// Read by psql, so the installers keep the app as plain files, not an archive
// (apps/desktop/electron-builder.yml).
const scripts = CITYDB_SCRIPTS;
const platform =
  process.platform === "win32" || process.platform === "darwin" ? process.platform : "linux";
const store = projectStore(app.getPath("userData"));
const opener = projectOpener({
  entry: serverEntry,
  store,
  instance: async () => {
    const local = await localState({ store, scripts });
    return local.state === "ready" ? local.instance.address : undefined;
  },
  ...example,
  settings: async () => {
    const saved = await store.languageModel();
    // One that cannot be read leaves "Ask EPSq" off; the Settings window says why.
    return saved.ok && saved.value !== undefined
      ? languageModelEnv(saved.value.model, saved.value.key)
      : {};
  },
  now: () => new Date(),
  opened: (open) => void window?.loadURL(`${projectOrigin(open.project.id)}/`),
});

/** Answers the shell's origins: the editor's pages, and the open project's API with its secret. */
function serveOrigins() {
  protocol.handle("epsq", (request) => {
    const route = routeOf(new URL(request.url), web, opener.server());
    if ("refused" in route) return new Response(route.refused, { status: 404 });
    if ("file" in route) return net.fetch(pathToFileURL(route.file).toString());
    if ("source" in route) return net.fetch(route.source);
    const headers = new Headers(request.headers);
    headers.set("Authorization", `Bearer ${route.token}`);
    return net.fetch(route.api, {
      method: request.method,
      headers,
      body: request.body,
      // Electron's fetch streams a request body only half-duplex.
      ...(request.body === null ? {} : { duplex: "half" }),
    } as RequestInit);
  });
}

const showStart = () => void window?.loadURL(`${START_ORIGIN}/`);

/**
 * Keeps a page on the shell's origins: links elsewhere open in the person's browser. Only
 * Settings and an installed case's guide get windows of their own, beside the editor.
 */
function guardLinks(contents: WebContents) {
  const external = (url: string) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
  };
  contents.setWindowOpenHandler(({ url }) => {
    if (url === SETTINGS_URL) {
      openSettings();
      return { action: "deny" };
    }
    const open = opener.current()?.project;
    if (open !== undefined && url.startsWith(`${projectOrigin(open.id)}/api/case/guide/`)) {
      const overrideBrowserWindowOptions = {
        width: 760,
        height: 900,
        webPreferences: { sandbox: true, contextIsolation: true },
      };
      return { action: "allow", overrideBrowserWindowOptions };
    }
    external(url);
    return { action: "deny" };
  });
  contents.on("did-create-window", (created) => guardLinks(created.webContents));
  contents.on("will-navigate", (event, url) => {
    if (url.startsWith("epsq://")) return;
    event.preventDefault();
    external(url);
  });
}

/** The window, which leaves the shell's origins only for the person's browser. */
function openWindow() {
  window = new BrowserWindow({
    width: 1440,
    height: 900,
    title: "EPSq",
    webPreferences: { sandbox: true, contextIsolation: true, preload },
  });
  guardLinks(window.webContents);
  // The start screen may have made, renamed or forgotten projects: Open Recent lists them anew.
  window.webContents.on("did-finish-load", () => void setMenu());
  // The editor's title, after the name of the project it shows: one is open at a time.
  window.on("page-title-updated", (event, title) => {
    const open = opener.current()?.project;
    if (open === undefined || !window?.webContents.getURL().startsWith(projectOrigin(open.id))) {
      return;
    }
    event.preventDefault();
    window.setTitle(`${open.name} · ${title}`);
  });
  window.on("closed", () => {
    window = undefined;
    settingsWindow?.close();
  });
  showStart();
}

/** The person's settings, in one window beside the editor: opening them never leaves a project. */
function openSettings() {
  if (settingsWindow !== undefined) return settingsWindow.focus();
  settingsWindow = new BrowserWindow({
    width: 680,
    height: 640,
    title: "Settings",
    fullscreenable: false,
    webPreferences: { sandbox: true, contextIsolation: true, preload },
  });
  guardLinks(settingsWindow.webContents);
  settingsWindow.on("closed", () => {
    settingsWindow = undefined;
  });
  void settingsWindow.loadURL(SETTINGS_URL);
}

/**
 * A saved project chosen in Open Recent: the open one shows again, another opens on the start
 * screen, which says how the opening goes while the open one stays open.
 */
function chooseRecent(id: string) {
  const open = opener.current()?.project;
  void window?.loadURL(open?.id === id ? `${projectOrigin(id)}/` : openProjectUrl(id));
}

/**
 * The menu: the system's own, with File › Open… back to the start screen and Open Recent,
 * Settings… where each system keeps it (in the app's menu on macOS, in File elsewhere), and
 * Help, which leads to the project's page.
 */
async function setMenu() {
  const recent = recentMenu(await store.projects(), opener.current()?.project.id, chooseRecent);
  const mac = process.platform === "darwin";
  const separator = { type: "separator" } as const;
  const settings = { label: "Settings…", accelerator: "CmdOrCtrl+,", click: openSettings };
  const appMenu: MenuItemConstructorOptions = {
    label: app.name,
    submenu: [
      { role: "about" },
      separator,
      settings,
      separator,
      { role: "services" },
      separator,
      { role: "hide" },
      { role: "hideOthers" },
      { role: "unhide" },
      separator,
      { role: "quit" },
    ],
  };
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(mac ? [appMenu] : []),
      {
        label: "File",
        submenu: [
          { label: "Open…", accelerator: "CmdOrCtrl+O", click: showStart },
          { label: "Open Recent", submenu: recent },
          separator,
          ...(mac
            ? [{ role: "close" as const }]
            : [settings, separator, { role: "quit" as const }]),
        ],
      },
      { role: "editMenu" },
      { role: "viewMenu" },
      { role: "windowMenu" },
      {
        role: "help",
        submenu: [
          { label: "EPSq on GitHub", click: () => void shell.openExternal(REPOSITORY) },
          {
            label: "Report a Problem…",
            click: () => void shell.openExternal(`${REPOSITORY}/issues/new`),
          },
        ],
      },
    ]),
  );
}

/** Downloads a file through the system's proxy settings; rejects after half a minute. */
async function download(url: string): Promise<Uint8Array> {
  const response = await net.fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** The file dialogs of backups, attached to the window; backups go to Documents by default. */
const backupFiles: BackupFiles = {
  saveBackup: async (name) => {
    const options = {
      title: "Back up the project",
      defaultPath: join(app.getPath("documents"), name),
      filters: [{ name: "EPSq backup", extensions: ["backup"] }],
    };
    const chosen = await (window === undefined
      ? dialog.showSaveDialog(options)
      : dialog.showSaveDialog(window, options));
    return chosen.canceled ? undefined : chosen.filePath;
  },
  openBackup: async () => {
    const options = {
      title: "Restore a backup",
      defaultPath: app.getPath("documents"),
      filters: [{ name: "EPSq backup", extensions: ["backup"] }],
      properties: ["openFile" as const],
    };
    const chosen = await (window === undefined
      ? dialog.showOpenDialog(options)
      : dialog.showOpenDialog(window, options));
    return chosen.canceled ? undefined : chosen.filePaths[0];
  },
};

app.whenReady().then(() => {
  serveBridge({
    files: backupFiles,
    ...example,
    download,
    now: () => new Date(),
    store,
    opener,
    scripts,
    checkEntry,
    checkModel: modelCheck(checkModelEntry),
    accountName,
    login: userInfo().username,
    platform,
    env: process.env,
  });
  serveOrigins();
  void setMenu();
  openWindow();
});

app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => opener.stop());
