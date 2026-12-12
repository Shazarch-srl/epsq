/**
 * The language model the server is started with (ADR-0034): the person's provider, model, key
 * and address, as the shell or the development environment names them.
 */
import { err, ok, type Result } from "@epsq/core";
import {
  anthropicProvider,
  type ChatProvider,
  compatibleProvider,
  openAiResponsesProvider,
} from "./model-providers.ts";

/** The settings that name a model (`EPSQ_LLM_*`); an empty one counts as absent. */
export interface ModelSettings {
  /** `anthropic`, `openai`, or the name a compatible server is recorded under. */
  readonly provider?: string | undefined;
  /** The exact model id, recorded with every operation the model prepares. */
  readonly model?: string | undefined;
  readonly apiKey?: string | undefined;
  /** Where a compatible server answers, or another address for a named provider. */
  readonly baseUrl?: string | undefined;
}

/** The settings as `EPSQ_LLM_*` variables name them: the environment's, or those the shell sends. */
export const modelSettingsOf = (
  env: Readonly<Record<string, string | undefined>>,
): ModelSettings => ({
  provider: env.EPSQ_LLM_PROVIDER,
  model: env.EPSQ_LLM_MODEL,
  apiKey: env.EPSQ_LLM_API_KEY,
  baseUrl: env.EPSQ_LLM_BASE_URL,
});

/**
 * The model the settings name, undefined when they name none, or what they lack. Nothing is sent
 * anywhere: whether the provider answers is for `check-model.ts`.
 */
export function modelFrom(
  settings: ModelSettings,
  request: typeof fetch = fetch,
): Result<ChatProvider, string> | undefined {
  const provider = settings.provider?.trim();
  const model = settings.model?.trim();
  const apiKey = settings.apiKey?.trim();
  const address = settings.baseUrl?.trim();
  if (!provider && !model && !apiKey && !address) return undefined;
  if (!provider) return err("The language model's provider is not named.");
  if (!model) return err(`No model of ${provider} is named.`);
  if (address && !/^https?:$/.test(URL.parse(address)?.protocol ?? "")) {
    return err(`${address} is not a web address, such as http://localhost:11434/v1.`);
  }
  const at = address ? { baseUrl: address.replace(/\/+$/, "") } : undefined;
  if (provider === "anthropic" || provider === "openai") {
    if (!apiKey) return err(`The key for ${provider} is missing.`);
    const make = provider === "anthropic" ? anthropicProvider : openAiResponsesProvider;
    return ok(make({ apiKey, model, fetch: request, ...at }));
  }
  // Never a default address: what is asked would go to a provider the person did not choose.
  if (at === undefined) {
    return err(`The address of ${provider} is missing, such as http://localhost:11434/v1.`);
  }
  return ok(
    compatibleProvider({ provider, model, fetch: request, ...at, ...(apiKey ? { apiKey } : {}) }),
  );
}
