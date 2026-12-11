import { describe, expect, it, vi } from "vitest";

// The module forks through Electron, which tests do not run; the line it reads needs none.
vi.mock("electron", () => ({ utilityProcess: {} }));
const { listeningPort } = await import("./server-process.ts");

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
