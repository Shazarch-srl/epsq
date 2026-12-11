/**
 * Where the shell keeps saved projects and the local server's settings: `projects.json` and
 * `local-server.json` in the user's data folder, and their passwords in `secrets.json` beside
 * them, each encrypted with the system keychain (Electron `safeStorage`, ADR-0030). All
 * survive updating, uninstalling and reinstalling EPSq.
 */
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { err, ok, type Result } from "@epsq/core";
import { safeStorage } from "electron";
import { type LocalServerConfig, parseLocalServerConfig } from "./local-instance.ts";
import { parseProjects, type SavedProject } from "./projects.ts";

/** The secret the local server's password is kept under, beside the projects' ids. */
const LOCAL_SERVER = "local-server";

/** Reads and writes the saved projects and their passwords in `folder`. */
export function projectStore(folder: string) {
  const projectsFile = join(folder, "projects.json");
  const secretsFile = join(folder, "secrets.json");
  const serverFile = join(folder, "local-server.json");

  /** The file's text, or undefined when it does not exist yet. */
  const read = async (file: string) => {
    try {
      return await readFile(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  };
  /** Writes through a temporary file, so a crash never leaves half a file. */
  const write = async (file: string, value: unknown) => {
    await writeFile(`${file}.new`, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
    await rename(`${file}.new`, file);
  };
  const readSecrets = async (): Promise<Record<string, string>> =>
    JSON.parse((await read(secretsFile)) ?? "{}") as Record<string, string>;

  const seal = async (id: string, password: string) => {
    const secrets = await readSecrets();
    secrets[id] = (await safeStorage.encryptStringAsync(password)).toString("base64");
    await write(secretsFile, secrets);
  };

  /** Whether passwords can be kept, or why not. */
  const canKeepPasswords = async (): Promise<Result<void, string>> =>
    (await safeStorage.isAsyncEncryptionAvailable())
      ? ok(undefined)
      : err("the system keychain is not available, so passwords cannot be kept safely");

  /** The secret kept under `id`, or why it cannot be read back. */
  const password = async (id: string): Promise<Result<string, string>> => {
    const sealed = (await readSecrets())[id];
    if (sealed === undefined) return err("its password is not saved on this computer");
    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
      return err("the system keychain is not available to read its password");
    }
    const opened = await safeStorage.decryptStringAsync(Buffer.from(sealed, "base64"));
    // The keychain's key changed since: seal it again with the new one.
    if (opened.shouldReEncrypt) await seal(id, opened.result);
    return ok(opened.result);
  };

  return {
    /** The saved projects, or why the list cannot be read. */
    async projects(): Promise<Result<SavedProject[], string>> {
      const text = await read(projectsFile);
      if (text === undefined) return ok([]);
      const parsed = parseProjects(text);
      return parsed.ok ? parsed : err(`${projectsFile} cannot be read: ${parsed.error}`);
    },
    async saveProjects(projects: readonly SavedProject[]): Promise<void> {
      await write(projectsFile, projects);
    },
    /** The project's password, or why it cannot be read back. */
    password,
    canKeepPasswords,
    /** Saves the project's password, encrypted; refuses when there is no keychain to do it. */
    async savePassword(id: string, secret: string): Promise<Result<void, string>> {
      const keychain = await canKeepPasswords();
      if (!keychain.ok) return keychain;
      await seal(id, secret);
      return ok(undefined);
    },
    /** Removes the project's password; a project not saved has none, which is no error. */
    async forgetPassword(id: string): Promise<void> {
      const { [id]: _forgotten, ...rest } = await readSecrets();
      await write(secretsFile, rest);
    },
    /**
     * The local server's settings and password, `undefined` before the guided setup has kept
     * any, or why they cannot be read.
     */
    async localServer(): Promise<
      Result<{ config: LocalServerConfig; password: string } | undefined, string>
    > {
      const text = await read(serverFile);
      if (text === undefined) return ok(undefined);
      const config = parseLocalServerConfig(text);
      if (!config.ok) return err(`${serverFile} cannot be read: ${config.error}`);
      const secret = await password(LOCAL_SERVER);
      if (!secret.ok) return err(`the local server cannot be used: ${secret.error}`);
      return ok({ config: config.value, password: secret.value });
    },
    /** Keeps the local server's settings and password; refuses when there is no keychain. */
    async saveLocalServer(
      config: LocalServerConfig,
      secret: string,
    ): Promise<Result<void, string>> {
      const keychain = await canKeepPasswords();
      if (!keychain.ok) return keychain;
      await seal(LOCAL_SERVER, secret);
      await write(serverFile, config);
      return ok(undefined);
    },
  };
}

export type ProjectStore = ReturnType<typeof projectStore>;
