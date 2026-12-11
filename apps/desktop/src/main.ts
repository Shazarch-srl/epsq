/**
 * EPSq Desktop's main process (ADR-0030, roadmap R12). This first slice opens the database the
 * PG* variables of its environment name: it starts the server for it with a launch secret and
 * the person (ADR-0031), and shows the editor from `epsq://app`. The start screen, projects,
 * connections and the private PostgreSQL come next.
 */
import { randomBytes } from "node:crypto";
import { userInfo } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { app, BrowserWindow, dialog, net, protocol, shell } from "electron";
import { APP_ORIGIN, routeOf } from "./app-origin.ts";
import { type RunningServer, startServer } from "./server-process.ts";

const serverEntry = fileURLToPath(new URL("../../server/src/main.ts", import.meta.url));
const webDir = fileURLToPath(new URL("../../web/dist/", import.meta.url));

/** The settings the shell hands the server: the connection and the project's, nothing else. */
const PASSED = /^(PG[A-Z]+|EPSQ_PROFILE|EPSQ_LLM_[A-Z_]+)$/;

// Before the app is ready: the scheme must be standard and secure for storage and fetch.
protocol.registerSchemesAsPrivileged([
  { scheme: "epsq", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let server: RunningServer | undefined;

/** Answers the editor's origin: its files, and the API with the launch secret added. */
function serveAppOrigin(running: RunningServer, token: string) {
  protocol.handle("epsq", (request) => {
    const route = routeOf(new URL(request.url), running.origin, webDir);
    if ("refused" in route) return new Response("Not found", { status: 404 });
    if ("file" in route) return net.fetch(pathToFileURL(route.file).toString());
    const headers = new Headers(request.headers);
    headers.set("Authorization", `Bearer ${token}`);
    return net.fetch(route.api, {
      method: request.method,
      headers,
      body: request.body,
      // Electron's fetch streams a request body only half-duplex.
      ...(request.body === null ? {} : { duplex: "half" }),
    } as RequestInit);
  });
}

/** The editor's window, which leaves its origin only for the person's browser. */
function openEditor() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    title: "EPSq",
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  const external = (url: string) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
  };
  window.webContents.setWindowOpenHandler(({ url }) => {
    external(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith(`${APP_ORIGIN}/`)) return;
    event.preventDefault();
    external(url);
  });
  void window.loadURL(`${APP_ORIGIN}/`);
}

app.whenReady().then(async () => {
  const token = randomBytes(32).toString("base64url");
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => PASSED.test(entry[0]) && entry[1] !== undefined,
    ),
  );
  try {
    server = await startServer({
      entry: serverEntry,
      env: { ...env, EPSQ_PERSON: userInfo().username, EPSQ_ACCESS_TOKEN: token },
    });
  } catch (error) {
    dialog.showErrorBox(
      "EPSq could not open the database",
      error instanceof Error ? error.message : String(error),
    );
    app.quit();
    return;
  }
  serveAppOrigin(server, token);
  openEditor();
});

app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => server?.stop());
