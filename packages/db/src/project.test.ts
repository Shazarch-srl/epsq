import { describe, expect, it } from "vitest";
import { type OwnerSession, prepareProject, scriptError } from "./project.ts";

describe("scriptError", () => {
  it("keeps the message of psql's last error, without its prefix or context", () => {
    const stderr = [
      "psql:create-db.sql:22: ERROR:  The SRID 999999 is not supported.",
      "CONTEXT:  PL/pgSQL function inline_code_block line 4 at RAISE",
    ].join("\n");
    expect(scriptError(stderr)).toBe("The SRID 999999 is not supported.");
  });

  it("keeps a program's own error when the server reported none", () => {
    expect(scriptError("pg_restore: error: input file is too short (read 0, expected 5)\n")).toBe(
      "input file is too short (read 0, expected 5)",
    );
  });

  it("finds no error in output without one", () => {
    expect(scriptError("psql: warning: extra command-line argument ignored\n")).toBeUndefined();
  });
});

describe("prepareProject", () => {
  it("names the step that failed when the server is gone and cannot be tidied up either", async () => {
    const connect = (): Promise<OwnerSession> =>
      Promise.reject(new AggregateError([new Error("connect ECONNREFUSED ::1:5432")]));
    const tools = {
      connect,
      maintenanceDatabase: "postgres",
      setUpCityDb: async () => {},
      migrations: [],
    };
    const worker = { role: "epsq_a_worker", password: "secret" };
    expect(await prepareProject(tools, { database: "epsq_a", srid: 25833, worker })).toEqual({
      ok: false,
      error: {
        step: "create the database",
        message:
          "connect ECONNREFUSED ::1:5432 (its database epsq_a may be left on the server: connect ECONNREFUSED ::1:5432)",
      },
    });
  });
});
