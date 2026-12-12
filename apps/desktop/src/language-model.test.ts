import { err, ok } from "@epsq/core";
import { describe, expect, it, vi } from "vitest";
import type { LanguageModel, Outcome } from "../../web/src/desktop-types.ts";
import {
  forgetLanguageModel,
  type LanguageModelDeps,
  languageModelEnv,
  parseLanguageModel,
  saveLanguageModel,
} from "./language-model.ts";

// Reached only when the app runs; loading it in a fresh checkout would install Electron.
vi.mock("electron", () => ({ utilityProcess: {} }));

const openai: LanguageModel = { provider: "openai", model: "m1", keyed: true };
const ollama: LanguageModel = {
  provider: "ollama",
  model: "qwen",
  address: "http://localhost:11434/v1",
  keyed: false,
};

/** Actions on an in-memory store; `asked` is what each check was given. */
function actions(options: {
  readonly saved?: { readonly model: LanguageModel; readonly key: string };
  readonly check?: Outcome;
  readonly keychain?: string;
}) {
  const state = { saved: options.saved, asked: [] as Record<string, string>[], configured: 0 };
  const deps: LanguageModelDeps = {
    store: {
      languageModel: async () => ok(state.saved),
      saveLanguageModel: async (model, key) => {
        state.saved = { model, key };
        return ok(undefined);
      },
      forgetLanguageModel: async () => {
        state.saved = undefined;
      },
      canKeepPasswords: async () =>
        options.keychain === undefined ? ok(undefined) : err(options.keychain),
    },
    opener: {
      configure: async () => {
        state.configured++;
      },
    },
    checkModel: async (env) => {
      state.asked.push(env);
      return options.check ?? { ok: true };
    },
  };
  return { deps, state };
}

describe("parseLanguageModel", () => {
  it("reads back what was saved, and says why it cannot", () => {
    expect(parseLanguageModel(JSON.stringify(ollama))).toEqual(ok(ollama));
    expect(parseLanguageModel('{"provider":"openai"}')).toEqual(
      err("it does not name a provider and a model"),
    );
    expect(parseLanguageModel("{").ok).toBe(false);
  });
});

describe("languageModelEnv", () => {
  it("names only what the model has", () => {
    expect(languageModelEnv(openai, "k")).toEqual({
      EPSQ_LLM_PROVIDER: "openai",
      EPSQ_LLM_MODEL: "m1",
      EPSQ_LLM_API_KEY: "k",
    });
    expect(languageModelEnv(ollama, "")).toEqual({
      EPSQ_LLM_PROVIDER: "ollama",
      EPSQ_LLM_MODEL: "qwen",
      EPSQ_LLM_BASE_URL: "http://localhost:11434/v1",
    });
  });
});

describe("saveLanguageModel", () => {
  it("saves a model that answered and gives it to the open project", async () => {
    const { deps, state } = actions({});
    const input = { provider: "openai", model: " m1 ", key: " k " };
    expect(await saveLanguageModel(deps, input)).toEqual({ ok: true });
    expect(state).toMatchObject({ saved: { model: openai, key: "k" }, configured: 1 });
  });

  it("saves nothing when the model cannot be used, and says why", async () => {
    const refused: Outcome = { ok: false, error: "invalid key" };
    const { deps, state } = actions({ check: refused });
    const input = { provider: "openai", model: "m1", key: "bad" };
    expect(await saveLanguageModel(deps, input)).toEqual(refused);
    expect(state).toMatchObject({ saved: undefined, configured: 0 });
  });

  it("keeps the saved key for another model of the same provider", async () => {
    const { deps, state } = actions({ saved: { model: openai, key: "k" } });
    await saveLanguageModel(deps, { provider: "openai", model: "m2", key: "" });
    expect(state.saved).toEqual({ model: { ...openai, model: "m2" }, key: "k" });
  });

  it("never sends the saved key to another provider or address", async () => {
    const keyed = { model: { ...ollama, keyed: true }, key: "secret" };
    for (const input of [
      { provider: "anthropic", model: "m", key: "" },
      { ...ollama, address: "https://elsewhere.example.org/v1", key: "" },
    ]) {
      const { deps, state } = actions({ saved: keyed });
      await saveLanguageModel(deps, input);
      expect(state.asked).toHaveLength(1);
      expect(state.asked[0]).not.toHaveProperty("EPSQ_LLM_API_KEY");
    }
  });

  it("refuses a server recorded under the name of a provider EPSq knows", async () => {
    const { deps, state } = actions({});
    expect(await saveLanguageModel(deps, { ...ollama, provider: "openai" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/another name/),
    });
    expect(state.asked).toEqual([]);
  });

  it("asks nothing with a key that could not be kept", async () => {
    const { deps, state } = actions({ keychain: "the system keychain is not available" });
    const input = { provider: "openai", model: "m1", key: "k" };
    expect(await saveLanguageModel(deps, input)).toMatchObject({ ok: false });
    expect(state.asked).toEqual([]);
  });
});

describe("forgetLanguageModel", () => {
  it("removes the model and takes it from the open project", async () => {
    const { deps, state } = actions({ saved: { model: openai, key: "k" } });
    expect(await forgetLanguageModel(deps)).toEqual({ ok: true });
    expect(state).toMatchObject({ saved: undefined, configured: 1 });
  });
});
