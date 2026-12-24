import { err, ok } from "@epsq/core";
import { describe, expect, it, vi } from "vitest";
import type { Outcome } from "../../web/src/desktop-types.ts";
import type { LocalInstance } from "./local-instance.ts";
import {
  type ActionDeps,
  backupName,
  backupProject,
  chooseBackup,
  readyInstance,
  removeProject,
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
  /** Why the local server does not answer; absent while it runs. */
  readonly stopped?: string;
  /** Why it will not delete a database; absent while it does. */
  readonly undeletable?: string;
}) {
  const deleted: string[] = [];
  const instance: Partial<LocalInstance> = {
    answers: async () => (options.stopped === undefined ? ok(undefined) : err(options.stopped)),
    delete: async (project) => {
      if (options.undeletable !== undefined) throw new Error(options.undeletable);
      deleted.push(project.database);
    },
  };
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
    localState: async () => ({ state: "ready", instance: instance as LocalInstance }),
    checkEntry: "/nowhere",
    files: {
      saveBackup: async () => options.chosen,
      openBackup: async () => options.chosen,
    },
    now: () => new Date("2026-12-11T10:00:00Z"),
  };
  return { deps, saved, passwords, deleted };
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

const STOPPED = "PostgreSQL is not running on port 5432 of this computer.";

describe("readyInstance", () => {
  it("says the local server is stopped before anything is made on it", async () => {
    const { deps } = actions({ projects: [], stopped: STOPPED });
    expect(await readyInstance(deps)).toEqual({
      ok: false,
      error: `The project was not made: ${STOPPED}`,
    });
  });
});

describe("removeProject", () => {
  it("removes a connection and its password, and deletes no database", async () => {
    const { deps, saved, passwords, deleted } = actions({ projects: [local, remote] });
    expect(await removeProject(deps, remote.id)).toEqual({ ok: true });
    expect(saved.projects).toEqual([local]);
    expect(passwords.has(remote.id)).toBe(false);
    expect(deleted).toEqual([]);
  });

  it("deletes a local project's database with its place in the list and its password", async () => {
    const { deps, saved, passwords, deleted } = actions({ projects: [local, remote] });
    expect(await removeProject(deps, local.id)).toEqual({ ok: true });
    expect(deleted).toEqual([local.database]);
    expect(saved.projects).toEqual([remote]);
    expect(passwords.has(local.id)).toBe(false);
  });

  it("keeps a local project in the list while the local server is stopped", async () => {
    const { deps, saved, passwords } = actions({ projects: [local], stopped: STOPPED });
    expect(await removeProject(deps, local.id)).toEqual({ ok: false, error: STOPPED });
    expect(saved.projects).toEqual([local]);
    expect(passwords.has(local.id)).toBe(true);
  });

  it("keeps a local project whose database could not be deleted, and says why", async () => {
    const { deps, saved } = actions({ projects: [local], undeletable: "permission denied" });
    expect(await removeProject(deps, local.id)).toEqual({
      ok: false,
      error: "Mitte survey was not deleted: permission denied",
    });
    expect(saved.projects).toEqual([local]);
  });

  it("keeps the project open in the editor", async () => {
    const { deps, saved, deleted } = actions({ projects: [local], open: local });
    expect(await removeProject(deps, local.id)).toEqual({
      ok: false,
      error: "Mitte survey is open: open another project first.",
    });
    expect(saved.projects).toEqual([local]);
    expect(deleted).toEqual([]);
  });
});
