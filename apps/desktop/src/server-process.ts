/**
 * The EPSq server as a child process of the shell (ADR-0030): the same code as in
 * development, started on a free loopback port with the launch secret and the person (ADR-0031).
 */
import { createInterface } from "node:readline";
import { utilityProcess } from "electron";
import type { ConnectionReport, Outcome } from "../../web/src/desktop-types.ts";

/** A server the shell started. */
export interface RunningServer {
  /** Where it listens, e.g. `http://127.0.0.1:52171`. */
  readonly origin: string;
  /** Gives it the person's settings, as the variables it would read them from. */
  configure(settings: Readonly<Record<string, string>>): void;
  /** Stops it; what it was doing is lost. */
  stop(): void;
}

/**
 * Runs the server's connection check (`apps/server/scripts/check-connection.ts` at `entry`) on
 * the database `env` names, and returns its report.
 */
export const runConnectionCheck = (options: CheckOptions): Promise<ConnectionReport> =>
  runCheck<ConnectionReport>("connection check", options);

/**
 * Runs the server's language model check (`apps/server/scripts/check-model.ts` at `entry`) on
 * the model `env` names, and returns its report.
 */
export const runModelCheck = (options: CheckOptions): Promise<Outcome> =>
  runCheck<Outcome>("language model check", options);

interface CheckOptions {
  readonly entry: string;
  readonly env: Readonly<Record<string, string>>;
}

/** Runs one of the server's checks, called `name`, and returns the report it prints as JSON. */
function runCheck<T>(name: string, options: CheckOptions): Promise<T> {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(options.entry, [], {
      env: { ...options.env },
      stdio: "pipe",
      serviceName: `EPSq ${name}`,
    });
    let out = "";
    let errors = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      errors += chunk.toString("utf8");
    });
    // Exit code 1 is a report too (it cannot be used, and why); no report is a bug.
    child.once("exit", () => {
      try {
        resolve(JSON.parse(out) as T);
      } catch {
        reject(new Error(`the ${name} gave no report: ${errors.trim() || out.trim()}`));
      }
    });
  });
}

/** The port in the server's `listening on` line; undefined for any other line. */
export function listeningPort(line: string): number | undefined {
  const match = /^epsq server listening on http:\/\/localhost:(\d+)$/.exec(line.trim());
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/**
 * Starts the server at `entry` with `env` and waits until it listens. Rejects with the last
 * thing it said when it stops first: why it would not open the database, for example.
 */
export function startServer(options: {
  readonly entry: string;
  readonly env: Readonly<Record<string, string>>;
}): Promise<RunningServer> {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(options.entry, [], {
      env: { ...options.env, PORT: "0" },
      stdio: "pipe",
      serviceName: "EPSq server",
    });
    let last = "";
    let started = false;
    // Whole lines: a chunk may end in the middle of one.
    const read = (input: NodeJS.ReadableStream | null, echo: (line: string) => void) => {
      if (input === null) return;
      createInterface({ input }).on("line", (line) => {
        if (line.trim() === "") return;
        echo(`server: ${line}`);
        last = line;
        const port = listeningPort(line);
        if (port !== undefined && !started) {
          started = true;
          resolve({
            origin: `http://127.0.0.1:${port}`,
            configure: (settings) => child.postMessage(settings),
            stop: () => child.kill(),
          });
        }
      });
    };
    read(child.stdout, console.log);
    read(child.stderr, console.error);
    child.once("exit", (code) => {
      if (!started) reject(new Error(last || `the server stopped with code ${code}`));
    });
  });
}
