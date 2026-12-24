import { describe, expect, it } from "vitest";
import { parseLocalServerConfig } from "./local-instance.ts";
import { connectFailure, loginsFor, programFolders, signInProblem } from "./local-setup.ts";

describe("programFolders", () => {
  it("looks for Postgres.app first on macOS, then the EDB installer and Homebrew", () => {
    const folders = programFolders("darwin", {});
    expect(folders[0]).toEqual({
      install: "postgres-app",
      bin: "/Applications/Postgres.app/Contents/Versions/latest/bin",
    });
    expect(folders).toContainEqual({ install: "edb", bin: "/Library/PostgreSQL/17/bin" });
    expect(folders).toContainEqual({
      install: "homebrew",
      bin: "/opt/homebrew/opt/postgresql@17/bin",
    });
  });

  it("counts Homebrew's libpq as the client alone, after every server installation", () => {
    const folders = programFolders("darwin", {});
    const firstClient = folders.findIndex((f) => f.install === "client");
    expect(folders[firstClient]?.bin).toBe("/opt/homebrew/opt/libpq@25/bin");
    expect(folders.slice(firstClient).every((f) => f.install === "client")).toBe(true);
  });

  it("looks where the EDB installer puts PostgreSQL on Windows, newest version first", () => {
    const folders = programFolders("win32", { ProgramFiles: "D:\\Programs" });
    expect(folders[0]?.bin).toBe("D:\\Programs\\PostgreSQL\\25\\bin");
    expect(folders).toContainEqual({ install: "edb", bin: "D:\\Programs\\PostgreSQL\\19\\bin" });
    expect(folders.at(-1)?.bin).toBe("D:\\Programs\\PostgreSQL\\14\\bin");
  });
});

describe("connectFailure", () => {
  it("knows a server that is not running, even behind both of localhost's addresses", () => {
    const refused = Object.assign(new Error("connect ECONNREFUSED ::1:5432"), {
      code: "ECONNREFUSED",
    });
    expect(connectFailure(refused)).toBe("refused");
    expect(connectFailure(new AggregateError([refused, refused]))).toBe("refused");
  });

  it("knows a server that keeps the person waiting, as when Postgres.app asks about EPSq", () => {
    expect(connectFailure(new Error("timeout expired"))).toBe("no-answer");
    expect(connectFailure(new Error("canceling authentication due to timeout"))).toBe("no-answer");
  });

  it("knows a server that wants a password, or got a wrong one", () => {
    expect(
      connectFailure(
        new Error("SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string"),
      ),
    ).toBe("password");
    expect(
      connectFailure(
        Object.assign(new Error('password authentication failed for user "postgres"'), {
          code: "28P01",
        }),
      ),
    ).toBe("password");
  });

  it("knows an account the server does not have", () => {
    const missing = Object.assign(new Error('role "ada" does not exist'), { code: "28000" });
    expect(connectFailure(missing)).toBe("no-role");
  });

  it("leaves any other failure for its own message", () => {
    expect(connectFailure(new Error("too many clients already"))).toBe("other");
  });
});

describe("signInProblem", () => {
  const refused = new AggregateError([
    Object.assign(new Error("connect ECONNREFUSED ::1:5432"), { code: "ECONNREFUSED" }),
  ]);

  it("says a stopped server is not running, and how its installation starts it", () => {
    const postgresApp = "/Applications/Postgres.app/Contents/Versions/latest/bin/psql";
    expect(signInProblem(refused, { port: 5432, psql: postgresApp })).toBe(
      "PostgreSQL is not running on port 5432 of this computer. Open Postgres.app and click Start, then try again.",
    );
    expect(signInProblem(refused, { port: 5433, psql: "/usr/bin/psql" })).toBe(
      "PostgreSQL is not running on port 5433 of this computer. Start its service, then try again.",
    );
  });

  it("keeps the server's own words when it answers and refuses", () => {
    const error = new Error("too many clients already");
    expect(signInProblem(error, { port: 5432, psql: "/usr/bin/psql" })).toBe(
      "The local server did not let EPSq in: too many clients already.",
    );
  });
});

describe("loginsFor", () => {
  it("tries the computer account, then postgres, on macOS", () => {
    expect(loginsFor("darwin", "ada", { port: 5432 })).toEqual(["ada", "postgres"]);
  });

  it("tries postgres elsewhere, and only the account the person named when they name one", () => {
    expect(loginsFor("win32", "ada", { port: 5432 })).toEqual(["postgres"]);
    expect(loginsFor("darwin", "ada", { port: 5432, user: "gis" })).toEqual(["gis"]);
  });
});

describe("parseLocalServerConfig", () => {
  it("reads back the settings it was kept as", () => {
    const config = { port: 5432, user: "ada", psql: "/Applications/Postgres.app/bin/psql" };
    expect(parseLocalServerConfig(JSON.stringify(config))).toEqual({ ok: true, value: config });
  });

  it("says why damaged settings cannot be read", () => {
    expect(parseLocalServerConfig('{"port": "5432"}')).toEqual({
      ok: false,
      error: "it does not name a port, an account and psql",
    });
  });
});
