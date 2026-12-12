/**
 * EPSq Desktop from the repository's sources (ADR-0034): Vite serves the start screen and the
 * editor, and the shell shows them on its own origins, so a change to the editor shows at once.
 * The server starts from its sources each time a project opens. A change to the shell itself
 * needs this command again. Arguments go to Electron (`--user-data-dir=…` for another list of
 * projects).
 */
import { type ChildProcess, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const PORT = "4305";
const origin = `http://127.0.0.1:${PORT}`;
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
// The package's main module is the path of Electron's program.
const electron = createRequire(import.meta.url)("electron") as unknown as string;
const vite = at("../../web/node_modules/vite/bin/vite.js");

const started: ChildProcess[] = [];
/** Runs a program until the other one, or the person, stops; then everything stops. */
function run(command: string, args: readonly string[], cwd: string, env: Record<string, string>) {
  const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: "inherit" });
  started.push(child);
  child.once("exit", (code) => stop(code ?? 0));
}
function stop(code: number) {
  for (const child of started) child.kill();
  process.exit(code);
}
process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));

/** Waits until Vite answers; a Vite that cannot start ends this script before. */
async function answering() {
  for (;;) {
    const ready = await fetch(`${origin}/start.html`).then(
      (response) => response.ok,
      () => false,
    );
    if (ready) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

run(process.execPath, [vite], at("../../web/"), { EPSQ_DESKTOP_VITE_PORT: PORT });
await answering();
run(electron, [at("../"), ...process.argv.slice(2)], at("../"), { EPSQ_WEB_DEV: origin });
