import { describe, expect, it } from "vitest";
import {
  connectionEnv,
  localProject,
  markOpened,
  parseProjects,
  projectEnv,
  type SavedProject,
  savedConnection,
  summaryOf,
} from "./projects.ts";

const local = localProject("0f8e2c1a-7b6d-4c3e-9a10-5e4f3d2c1b0a", {
  name: " Mitte survey ",
  srid: 25833,
  person: "Ada Lovelace",
});
const remote = savedConnection("c1", {
  name: "City model",
  host: "db.example.org",
  port: 5432,
  database: "citymodel",
  user: "epsq_reader",
  password: "not saved here",
  person: "Ada Lovelace",
});

describe("localProject", () => {
  it("names the database and worker role from the id, not from the project's name", () => {
    expect(local).toMatchObject({
      name: "Mitte survey",
      database: "epsq_0f8e2c1a7b6d",
      role: "epsq_0f8e2c1a7b6d_worker",
    });
  });
});

describe("savedConnection", () => {
  it("keeps no password", () => {
    expect(JSON.stringify(remote)).not.toContain("not saved here");
  });
});

describe("parseProjects", () => {
  it("reads back the list it was saved as", () => {
    expect(parseProjects(JSON.stringify([local, remote]))).toEqual({
      ok: true,
      value: [local, remote],
    });
  });

  it("says why a damaged list cannot be read", () => {
    expect(parseProjects("[{")).toMatchObject({ ok: false });
    expect(parseProjects('[{"id": "x"}]')).toEqual({
      ok: false,
      error: "it is not a list of projects",
    });
  });
});

describe("connectionEnv", () => {
  const target = { host: "localhost", port: 5432, database: "d", user: "u", password: "p" };

  it("connects to this machine without requiring TLS", () => {
    expect(connectionEnv(target)).toEqual({
      PGHOST: "localhost",
      PGPORT: "5432",
      PGDATABASE: "d",
      PGUSER: "u",
      PGPASSWORD: "p",
    });
  });

  it("gives an IPv6 address without the brackets of a URL", () => {
    expect(connectionEnv({ ...target, host: "[::1]" })).toEqual(
      connectionEnv({ ...target, host: "::1" }),
    );
  });

  it("requires TLS with a matching certificate for a host elsewhere", () => {
    expect(connectionEnv({ ...target, host: "db.example.org" })).toMatchObject({
      PGSSLMODE: "verify-full",
    });
  });
});

describe("projectEnv", () => {
  it("opens a local project as its worker role on the local server", () => {
    expect(projectEnv(local, "pw", { host: "127.0.0.1", port: 54331 })).toEqual({
      ok: true,
      value: expect.objectContaining({
        PGPORT: "54331",
        PGDATABASE: "epsq_0f8e2c1a7b6d",
        PGUSER: "epsq_0f8e2c1a7b6d_worker",
      }),
    });
  });

  it("cannot open a local project before the local server is set up", () => {
    expect(projectEnv(local, "pw", undefined)).toMatchObject({ ok: false });
  });
});

describe("markOpened", () => {
  it("puts the project just opened first", () => {
    const earlier: SavedProject = { ...remote, lastOpened: "2026-12-01T10:00:00.000Z" };
    const now = new Date("2026-12-11T09:00:00.000Z");
    expect(markOpened([earlier, local], local.id, now).map((p) => p.id)).toEqual([
      local.id,
      remote.id,
    ]);
  });
});

describe("summaryOf", () => {
  it("says where each project is, without the default port", () => {
    expect(summaryOf(local).where).toBe("Local project · EPSG:25833");
    expect(summaryOf(remote).where).toBe("citymodel on db.example.org");
    expect(summaryOf({ ...remote, port: 6432 }).where).toBe("citymodel on db.example.org:6432");
  });
});
