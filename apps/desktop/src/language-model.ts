/**
 * The person's language model (ADR-0034): the provider, model and address the Settings window
 * saves, the same for every project, with its key in the system keychain. The open project's
 * server gets them, for the editor's "Ask EPSq".
 */
import { err, ok, type Result } from "@epsq/core";
import type { LanguageModel, Outcome } from "../../web/src/desktop-types.ts";
import { record, text } from "./bridge-input.ts";
import type { ProjectOpener } from "./open-project.ts";
import type { ProjectStore } from "./project-store.ts";
import { runModelCheck } from "./server-process.ts";

/** Reads the saved model back, or says why it cannot be read. */
export function parseLanguageModel(json: string): Result<LanguageModel, string> {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (error) {
    return err(error instanceof Error ? error.message : String(error));
  }
  const model = fieldsOf(value);
  return model.provider === "" || model.model === ""
    ? err("it does not name a provider and a model")
    : ok(model);
}

function fieldsOf(value: unknown): LanguageModel {
  const fields = record(value);
  const address = text(fields.address);
  return {
    provider: text(fields.provider),
    model: text(fields.model),
    ...(address === "" ? {} : { address }),
    keyed: fields.keyed === true,
  };
}

/** The variables a server or a check reads the model from (apps/server/src/model-settings.ts). */
export function languageModelEnv(model: LanguageModel, key: string): Record<string, string> {
  return {
    EPSQ_LLM_PROVIDER: model.provider,
    EPSQ_LLM_MODEL: model.model,
    ...(key === "" ? {} : { EPSQ_LLM_API_KEY: key }),
    ...(model.address === undefined ? {} : { EPSQ_LLM_BASE_URL: model.address }),
  };
}

/** What the actions work with. */
export interface LanguageModelDeps {
  readonly store: Pick<
    ProjectStore,
    "languageModel" | "saveLanguageModel" | "forgetLanguageModel" | "canKeepPasswords"
  >;
  readonly opener: Pick<ProjectOpener, "configure">;
  /** Asks the model the variables name for one word: whether it can be used, or why not. */
  readonly checkModel: (env: Record<string, string>) => Promise<Outcome>;
}

/** The check the shell runs, as the script at `entry`. */
export const modelCheck =
  (entry: string): LanguageModelDeps["checkModel"] =>
  (env) =>
    runModelCheck({ entry, env });

/** Checks the model the page sent, saves it, and gives it to the open project. */
export async function saveLanguageModel(deps: LanguageModelDeps, input: unknown): Promise<Outcome> {
  const given = fieldsOf(input);
  if (given.address !== undefined && ["anthropic", "openai"].includes(given.provider)) {
    const error = `Record this server under another name: ${given.provider} is a provider of its own.`;
    return { ok: false, error };
  }
  const typed = text(record(input).key);
  const key = typed === "" ? await savedKey(deps, given) : ok(typed);
  if (!key.ok) return key;
  const model = { ...given, keyed: key.value !== "" };
  if (model.keyed) {
    const keychain = await deps.store.canKeepPasswords();
    if (!keychain.ok) return { ok: false, error: `The model was not saved: ${keychain.error}.` };
  }
  const checked = await deps.checkModel(languageModelEnv(model, key.value));
  if (!checked.ok) return checked;
  const saved = await deps.store.saveLanguageModel(model, key.value);
  if (!saved.ok) return { ok: false, error: `The model was not saved: ${saved.error}.` };
  await deps.opener.configure();
  return { ok: true };
}

/**
 * The saved key when `given` still asks the same provider at the same address, "" for none. A
 * key never goes to a provider it was not typed for.
 */
async function savedKey(
  deps: Pick<LanguageModelDeps, "store">,
  given: LanguageModel,
): Promise<Result<string, string>> {
  const saved = await deps.store.languageModel();
  // Unreadable settings are replaced by the ones given now, which then need their key.
  if (!saved.ok || saved.value === undefined) return ok("");
  const { model, key } = saved.value;
  return ok(model.provider === given.provider && model.address === given.address ? key : "");
}

/** Removes the saved model and its key: "Ask EPSq" is then off. */
export async function forgetLanguageModel(deps: LanguageModelDeps): Promise<Outcome> {
  await deps.store.forgetLanguageModel();
  await deps.opener.configure();
  return { ok: true };
}
