/**
 * Where the shell keeps saved projects, the local server's settings and the language model:
 * `projects.json`, `local-server.json` and `language-model.json` in the user's data folder, and
 * their passwords and key in `secrets.json` beside them, each encrypted with the system keychain
 * (Electron `safeStorage`, ADR-0030). All survive updating, uninstalling and reinstalling EPSq.
 */
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { err, ok, type Result } from "@epsq/core";
import { safeStorage } from "electron";
import type { LanguageModel } from "../../web/src/desktop-types.ts";
import { parseLanguageModel } from "./language-model.ts";
import { type LocalServerConfig, parseLocalServerConfig } from "./local-instance.ts";
import { parseProjects, type SavedProject } from "./projects.ts";

/** The secret the local server's password is kept under, beside the projects' ids. */
const LOCAL_SERVER = "local-server";
/** The secret the language model's key is kept under. */
const LANGUAGE_MODEL = "language-model";

/**
 * Reads and writes the saved projects and their passwords in `folder`; `listed` is told each
 * time the list of projects is saved.
 */
export function projectStore(folder: string, listed: () => void) {
  const projectsFile = join(folder, "projects.json");
  const secretsFile = join(folder, "secrets.json");
  const serverFile = join(folder, "local-server.json");
  const modelFile = join(folder, "language-model.json");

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

  /** The secret kept under `id`, a password or a key, or why it cannot be read back. */
  const unseal = async (id: string, what: "password" | "key"): Promise<Result<string, string>> => {
    const sealed = (await readSecrets())[id];
    if (sealed === undefined) return err(`its ${what} is not saved on this computer`);
    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
      return err(`the system keychain is not available to read its ${what}`);
    }
    const opened = await safeStorage.decryptStringAsync(Buffer.from(sealed, "base64"));
    // The keychain's key changed since: seal it again with the new one.
    if (opened.shouldReEncrypt) await seal(id, opened.result);
    return ok(opened.result);
  };

  /** Removes the secret kept under `id`; none kept is no error. */
  const forget = async (id: string): Promise<void> => {
    const { [id]: _forgotten, ...rest } = await readSecrets();
    await write(secretsFile, rest);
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
      listed();
    },
    /** The project's password, or why it cannot be read back. */
    password: (id: string) => unseal(id, "password"),
    canKeepPasswords,
    /** Saves the project's password, encrypted; refuses when there is no keychain to do it. */
    async savePassword(id: string, secret: string): Promise<Result<void, string>> {
      const keychain = await canKeepPasswords();
      if (!keychain.ok) return keychain;
      await seal(id, secret);
      return ok(undefined);
    },
    /** Removes the project's password; a project not saved has none, which is no error. */
    forgetPassword: forget,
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
      const secret = await unseal(LOCAL_SERVER, "password");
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
    /**
     * The language model and its key ("" when it needs none), undefined until one is set up, or
     * why they cannot be read.
     */
    async languageModel(): Promise<
      Result<{ model: LanguageModel; key: string } | undefined, string>
    > {
      const text = await read(modelFile);
      if (text === undefined) return ok(undefined);
      const model = parseLanguageModel(text);
      if (!model.ok) return err(`${modelFile} cannot be read: ${model.error}`);
      if (!model.value.keyed) return ok({ model: model.value, key: "" });
      const key = await unseal(LANGUAGE_MODEL, "key");
      return key.ok
        ? ok({ model: model.value, key: key.value })
        : err(`${model.value.provider} cannot be used: ${key.error}`);
    },
    /** Keeps the language model and its key, if it has one; a key needs the keychain. */
    async saveLanguageModel(model: LanguageModel, key: string): Promise<Result<void, string>> {
      if (key === "") {
        await forget(LANGUAGE_MODEL);
      } else {
        const keychain = await canKeepPasswords();
        if (!keychain.ok) return keychain;
        await seal(LANGUAGE_MODEL, key);
      }
      await write(modelFile, model);
      return ok(undefined);
    },
    async forgetLanguageModel(): Promise<void> {
      await rm(modelFile, { force: true });
      await forget(LANGUAGE_MODEL);
    },
  };
}

export type ProjectStore = ReturnType<typeof projectStore>;
