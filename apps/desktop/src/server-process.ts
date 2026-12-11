/**
 * The EPSq server as a child process of the shell (ADR-0030): the same code as the Docker
 * image, started on a free loopback port with the launch secret and the person (ADR-0031).
 */
import { utilityProcess } from "electron";
import type { ConnectionReport } from "../../web/src/desktop-types.ts";

/** A server the shell started. */
export interface RunningServer {
  /** Where it listens, e.g. `http://127.0.0.1:52171`. */
  readonly origin: string;
  /** Stops it; what it was doing is lost, as when the stack stops. */
  stop(): void;
}

/**
 * Runs the server's connection check (`apps/server/scripts/check-connection.ts` at `entry`) on
 * the database `env` names, and returns its report.
 */
export function runConnectionCheck(options: {
  readonly entry: string;
  readonly env: Readonly<Record<string, string>>;
}): Promise<ConnectionReport> {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(options.entry, [], {
      env: { ...options.env },
      stdio: "pipe",
      serviceName: "EPSq connection check",
    });
    let out = "";
    let errors = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      errors += chunk.toString("utf8");
    });
    // Exit code 1 is a report too (unavailable or incompatible); no report is a bug.
    child.once("exit", () => {
      try {
        resolve(JSON.parse(out) as ConnectionReport);
      } catch {
        reject(new Error(`the connection check gave no report: ${errors.trim() || out.trim()}`));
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
    const read = (chunk: Buffer, echo: (line: string) => void) => {
      for (const line of chunk.toString("utf8").split("\n")) {
        if (line.trim() === "") continue;
        echo(`server: ${line}`);
        last = line;
        const port = listeningPort(line);
        if (port !== undefined && !started) {
          started = true;
          resolve({ origin: `http://127.0.0.1:${port}`, stop: () => child.kill() });
        }
      }
    };
    child.stdout?.on("data", (chunk: Buffer) => read(chunk, console.log));
    child.stderr?.on("data", (chunk: Buffer) => read(chunk, console.error));
    child.once("exit", (code) => {
      if (!started) reject(new Error(last || `the server stopped with code ${code}`));
    });
  });
}
