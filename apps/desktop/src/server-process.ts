/**
 * The EPSq server as a child process of the shell (ADR-0030): the same code as the Docker
 * image, started on a free loopback port with the launch secret and the person (ADR-0031).
 */
import { utilityProcess } from "electron";

/** A server the shell started. */
export interface RunningServer {
  /** Where it listens, e.g. `http://127.0.0.1:52171`. */
  readonly origin: string;
  /** Stops it; what it was doing is lost, as when the stack stops. */
  stop(): void;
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
