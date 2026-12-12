import { err, ok } from "@epsq/core";
import { describe, expect, it, vi } from "vitest";
import type { Outcome } from "../../web/src/desktop-types.ts";
import {
  type ActionDeps,
  backupName,
  backupProject,
  chooseBackup,
  forgetConnection,
  saveSettings,
} from "./project-actions.ts";
import { localProject, type SavedProject, savedConnection } from "./projects.ts";

// Reached only when the app runs; loading it in a fresh checkout would install Electron.
vi.mock("electron", () => ({ utilityProcess: {} }));

const local = localProject("0f8e2c1a-7b6d-4c3e-9a10-5e4f3d2c1b0a", {
  name: "Mitte survey",
  srid: 25833,
  person: "Ada Lovelace",
});
const remote = savedConnection("c1", {
  name: "City model",
  host: "db.example.org",
  port: 5432,
  database: "citymodel",
  user: "epsq_reader",
  password: "",
  person: "Ada Lovelace",
});

/** Actions on an in-memory store; what they save and open is read back from it. */
function actions(options: {
  readonly projects: readonly SavedProject[];
  readonly open?: SavedProject;
  readonly chosen?: string;
}) {
  const saved = { projects: [...options.projects] };
  const passwords = new Map(options.projects.map((p) => [p.id, `secret of ${p.id}`]));
  const deps: ActionDeps = {
    store: {
      projects: async () => ok(saved.projects),
      saveProjects: async (projects) => {
        saved.projects = [...projects];
      },
      password: async (id) => {
        const secret = passwords.get(id);
        return secret === undefined ? err("no password is saved") : ok(secret);
      },
      savePassword: async (id, secret) => {
        passwords.set(id, secret);
        return ok(undefined);
      },
      forgetPassword: async (id) => {
        passwords.delete(id);
      },
      canKeepPasswords: async () => ok(undefined),
      localServer: async () =>
        ok({ config: { port: 5432, user: "postgres", psql: "/usr/bin/psql" }, password: "" }),
    },
    opener: {
      open: async (): Promise<Outcome> => ({ ok: true }),
      current: () =>
        options.open === undefined
          ? undefined
          : {
              project: options.open,
              server: { origin: "", configure: () => {}, stop: () => {} },
              token: "",
            },
    },
    scripts: "/nowhere",
    checkEntry: "/nowhere",
    files: {
      saveBackup: async () => options.chosen,
      openBackup: async () => options.chosen,
    },
    now: () => new Date("2026-12-11T10:00:00Z"),
  };
  return { deps, saved, passwords };
}

describe("backupName", () => {
  it("names the file for the project and the day, without characters file systems refuse", () => {
    const project = { ...local, name: 'Mitte: blocks 1/2 "draft"' };
    expect(backupName(project, new Date("2026-12-11T23:00:00Z"))).toBe(
      "Mitte- blocks 1-2 -draft- 2026-12-11.backup",
    );
  });
});

describe("chooseBackup", () => {
  it("suggests the project's name from the backup's file name", async () => {
    const { deps } = actions({ projects: [], chosen: "/home/ada/Mitte survey 2026-12-11.backup" });
    expect(await chooseBackup(deps)).toEqual({
      file: "/home/ada/Mitte survey 2026-12-11.backup",
      name: "Mitte survey",
    });
  });

  it("answers nothing when the person cancels", async () => {
    expect(await chooseBackup(actions({ projects: [] }).deps)).toBeUndefined();
  });
});

describe("backupProject", () => {
  it("writes nothing when the person cancels the save dialog", async () => {
    const { deps } = actions({ projects: [local] });
    expect(await backupProject(deps, local.id)).toEqual({ state: "cancelled" });
  });

  it("refuses a saved connection: its database is managed elsewhere", async () => {
    const { deps } = actions({ projects: [remote], chosen: "/tmp/x.backup" });
    expect(await backupProject(deps, remote.id)).toEqual({
      state: "failed",
      error: "Only local projects are backed up by EPSq.",
    });
  });
});

describe("saveSettings", () => {
  it("renames a local project and changes who approves, leaving the others as they were", async () => {
    const { deps, saved } = actions({ projects: [local, remote] });
    const outcome = await saveSettings(deps, {
      id: local.id,
      name: " Mitte 2027 ",
      person: "Grace Hopper",
    });
    expect(outcome).toEqual({ ok: true });
    expect(saved.projects).toEqual([
      { ...local, name: "Mitte 2027", person: "Grace Hopper" },
      remote,
    ]);
  });

  it("keeps a connection's password when no new one is given and its details are unchanged", async () => {
    const { deps, saved, passwords } = actions({ projects: [remote] });
    const outcome = await saveSettings(deps, {
      id: remote.id,
      name: "City model 2027",
      person: "Ada Lovelace",
      connection: {
        host: "db.example.org",
        port: 5432,
        database: "citymodel",
        user: "epsq_reader",
        password: "",
      },
    });
    expect(outcome).toEqual({ ok: true });
    expect(saved.projects).toEqual([{ ...remote, name: "City model 2027" }]);
    expect(passwords.get(remote.id)).toBe("secret of c1");
  });

  it("refuses a project without a name, and saves nothing", async () => {
    const { deps, saved } = actions({ projects: [local] });
    expect(await saveSettings(deps, { id: local.id, name: " ", person: "Ada" })).toEqual({
      ok: false,
      error: "A project needs a name and the name used for approvals.",
    });
    expect(saved.projects).toEqual([local]);
  });
});

describe("forgetConnection", () => {
  it("removes the connection and its password", async () => {
    const { deps, saved, passwords } = actions({ projects: [local, remote] });
    expect(await forgetConnection(deps, remote.id)).toEqual({ ok: true });
    expect(saved.projects).toEqual([local]);
    expect(passwords.has(remote.id)).toBe(false);
  });

  it("keeps the connection open in the editor", async () => {
    const { deps, saved } = actions({ projects: [remote], open: remote });
    expect(await forgetConnection(deps, remote.id)).toEqual({
      ok: false,
      error: "This connection is open: open another project first.",
    });
    expect(saved.projects).toEqual([remote]);
  });

  it("does not forget a local project, whose database lives on this computer", async () => {
    const { deps } = actions({ projects: [local] });
    expect(await forgetConnection(deps, local.id)).toEqual({
      ok: false,
      error: "Only saved connections can be forgotten.",
    });
  });
});
