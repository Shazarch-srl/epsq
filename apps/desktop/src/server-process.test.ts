import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";

// The module forks through Electron, which tests do not run: a child that says what a test writes.
const child = Object.assign(new EventEmitter(), {
  stdout: new PassThrough(),
  stderr: new PassThrough(),
});
vi.mock("electron", () => ({ utilityProcess: { fork: () => child } }));
const { listeningPort, startServer } = await import("./server-process.ts");

describe("startServer", () => {
  it("reads a listening line that arrives in two pieces", async () => {
    const starting = startServer({ entry: "server.mjs", env: {} });
    child.stdout.write("epsq server listening on http://loc");
    child.stdout.write("alhost:52171\n");
    expect((await starting).origin).toBe("http://127.0.0.1:52171");
  });
});

describe("listeningPort", () => {
  it("reads the port the server took from its listening line", () => {
    expect(listeningPort("epsq server listening on http://localhost:52171\n")).toBe(52171);
  });

  it("finds no port in the server's other lines", () => {
    expect(listeningPort("database role epsq: may edit")).toBeUndefined();
    expect(listeningPort("cannot open the database: listening on http://localhost:1")).toBe(
      undefined,
    );
  });
});
