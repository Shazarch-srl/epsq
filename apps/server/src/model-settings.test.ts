import { describe, expect, it } from "vitest";
import { modelFrom } from "./model-settings.ts";

/** The address each request went to, for a model made from `settings`. */
async function addressAsked(settings: Parameters<typeof modelFrom>[0]) {
  const asked: string[] = [];
  const model = modelFrom(settings, (async (url: string) => {
    asked.push(url);
    return new Response("{}");
  }) as typeof fetch);
  if (!model?.ok) throw new Error(model?.error ?? "no model");
  await model.value.turn({ system: "", tools: [], messages: [] });
  return asked;
}

describe("modelFrom", () => {
  it("names no model when nothing is set, as compose leaves empty settings", () => {
    expect(modelFrom({})).toBeUndefined();
    expect(modelFrom({ provider: "", model: "", apiKey: "", baseUrl: "" })).toBeUndefined();
  });

  it("asks Anthropic and OpenAI where they answer", async () => {
    expect(await addressAsked({ provider: "anthropic", model: "m", apiKey: "k" })).toEqual([
      "https://api.anthropic.com/v1/messages",
    ]);
    expect(await addressAsked({ provider: "openai", model: "m", apiKey: "k" })).toEqual([
      "https://api.openai.com/v1/responses",
    ]);
  });

  it("asks a compatible server at its address, with or without a key", async () => {
    const baseUrl = "http://localhost:11434/v1/";
    expect(await addressAsked({ provider: "ollama", model: "m", baseUrl })).toEqual([
      "http://localhost:11434/v1/chat/completions",
    ]);
  });

  it("refuses a compatible server without an address rather than ask another provider", () => {
    expect(modelFrom({ provider: "ollama", model: "m", apiKey: "k" })).toEqual({
      ok: false,
      error: "The address of ollama is missing, such as http://localhost:11434/v1.",
    });
  });

  it("says what is missing or wrong", () => {
    const error = (settings: Parameters<typeof modelFrom>[0]) => {
      const model = modelFrom(settings);
      return model?.ok === false ? model.error : undefined;
    };
    expect(error({ model: "m", apiKey: "k" })).toMatch(/provider is not named/);
    expect(error({ provider: "openai", apiKey: "k" })).toMatch(/No model of openai/);
    expect(error({ provider: "anthropic", model: "m" })).toMatch(/key for anthropic is missing/);
    expect(error({ provider: "ollama", model: "m", baseUrl: "localhost:11434" })).toMatch(
      /not a web address/,
    );
  });
});
