import { describe, expect, it, vi } from "vitest";
import {
  anthropicProvider,
  compatibleProvider,
  openAiResponsesProvider,
} from "./model-providers.ts";

/** A fetch that records requests and answers `reply`. */
function fakeFetch(reply: unknown, status = 200) {
  const requests: {
    url: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
  }[] = [];
  const request = (async (url: string, init: RequestInit) => {
    requests.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(String(init.body)) as Record<string, unknown>,
    });
    return new Response(JSON.stringify(reply), { status });
  }) as typeof fetch;
  return { request, requests };
}

const TOOLS = [{ name: "find", description: "Find features", inputSchema: { type: "object" } }];

describe("anthropicProvider", () => {
  it("sends tools and tool results in the Messages API shape and reads tool calls", async () => {
    const { request, requests } = fakeFetch({
      content: [
        { type: "text", text: "Looking." },
        { type: "tool_use", id: "t1", name: "find", input: { class: "Building" } },
      ],
      stop_reason: "tool_use",
    });
    const provider = anthropicProvider({ apiKey: "k", model: "claude-test", fetch: request });
    const turn = await provider.turn({
      system: "S",
      tools: TOOLS,
      messages: [
        { role: "user", text: "How many buildings?" },
        { role: "assistant", calls: [{ id: "t0", name: "find", args: {} }] },
        { role: "tool", results: [{ id: "t0", content: "{}", isError: false }] },
      ],
    });
    expect(turn).toEqual({
      ok: true,
      text: "Looking.",
      calls: [{ id: "t1", name: "find", args: { class: "Building" } }],
    });
    const [sent] = requests;
    expect(sent?.url).toBe("https://api.anthropic.com/v1/messages");
    expect(sent?.headers["x-api-key"]).toBe("k");
    // The guide, the tools and the conversation so far are read from the cache each round.
    expect(sent?.body.cache_control).toEqual({ type: "ephemeral" });
    expect(sent?.body.tools).toEqual([
      { name: "find", description: "Find features", input_schema: { type: "object" } },
    ]);
    expect(sent?.body.messages).toEqual([
      { role: "user", content: "How many buildings?" },
      { role: "assistant", content: [{ type: "tool_use", id: "t0", name: "find", input: {} }] },
      {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "t0", content: "{}", is_error: false }],
      },
    ]);
  });

  it("returns the provider's refusal as a value", async () => {
    const { request } = fakeFetch({ error: { message: "invalid x-api-key" } }, 401);
    const turn = await anthropicProvider({ apiKey: "bad", model: "m", fetch: request }).turn({
      system: "",
      tools: [],
      messages: [],
    });
    expect(turn).toEqual({
      ok: false,
      error: "The model's provider refused the request: invalid x-api-key",
    });
  });
});

describe("compatibleProvider", () => {
  it("speaks Chat Completions to the server at its address", async () => {
    const { request, requests } = fakeFetch({
      choices: [
        {
          message: {
            content: null,
            tool_calls: [
              {
                id: "c1",
                type: "function",
                function: { name: "find", arguments: '{"class":"Building"}' },
              },
            ],
          },
        },
      ],
    });
    const provider = compatibleProvider({
      provider: "local",
      model: "llama",
      baseUrl: "http://localhost:11434/v1",
      fetch: request,
    });
    const turn = await provider.turn({
      system: "S",
      tools: TOOLS,
      messages: [
        { role: "user", text: "Hi" },
        { role: "assistant", calls: [{ id: "c0", name: "find", args: {} }] },
        { role: "tool", results: [{ id: "c0", content: "{}", isError: false }] },
      ],
    });
    expect(turn).toEqual({
      ok: true,
      calls: [{ id: "c1", name: "find", args: { class: "Building" } }],
    });
    const [sent] = requests;
    expect(sent?.url).toBe("http://localhost:11434/v1/chat/completions");
    expect(sent?.headers.authorization).toBeUndefined();
    expect(sent?.body.messages).toEqual([
      { role: "system", content: "S" },
      { role: "user", content: "Hi" },
      {
        role: "assistant",
        content: null,
        tool_calls: [{ id: "c0", type: "function", function: { name: "find", arguments: "{}" } }],
      },
      { role: "tool", tool_call_id: "c0", content: "{}" },
    ]);
  });
});

describe("openAiResponsesProvider", () => {
  it("speaks the Responses API, storing nothing, and reads tool calls and text", async () => {
    const { request, requests } = fakeFetch({
      output: [
        { type: "reasoning", id: "rs1", summary: [] },
        {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "Looking." }],
        },
        { type: "function_call", call_id: "c1", name: "find", arguments: '{"class":"Building"}' },
      ],
    });
    const provider = openAiResponsesProvider({ apiKey: "k", model: "m", fetch: request });
    const turn = await provider.turn({
      system: "S",
      tools: TOOLS,
      messages: [
        { role: "user", text: "Hi" },
        { role: "assistant", text: "Sure.", calls: [{ id: "c0", name: "find", args: {} }] },
        { role: "tool", results: [{ id: "c0", content: "{}", isError: false }] },
      ],
    });
    expect(turn).toEqual({
      ok: true,
      text: "Looking.",
      calls: [{ id: "c1", name: "find", args: { class: "Building" } }],
    });
    const [sent] = requests;
    expect(sent?.url).toBe("https://api.openai.com/v1/responses");
    expect(sent?.headers.authorization).toBe("Bearer k");
    expect(sent?.body).toMatchObject({ model: "m", instructions: "S", store: false });
    expect(sent?.body.tools).toEqual([
      {
        type: "function",
        name: "find",
        description: "Find features",
        parameters: { type: "object" },
      },
    ]);
    expect(sent?.body.input).toEqual([
      { role: "user", content: "Hi" },
      { role: "assistant", content: "Sure." },
      { type: "function_call", call_id: "c0", name: "find", arguments: "{}" },
      { type: "function_call_output", call_id: "c0", output: "{}" },
    ]);
  });

  it("returns the provider's refusal as a value", async () => {
    const { request } = fakeFetch({ error: { message: "Invalid key" } }, 401);
    const provider = openAiResponsesProvider({ apiKey: "k", model: "m", fetch: request });
    expect(await provider.turn({ system: "S", tools: TOOLS, messages: [] })).toEqual({
      ok: false,
      error: "The model's provider refused the request: Invalid key",
    });
  });
});

describe("a provider the network fails", () => {
  /** A fetch whose first `failures` calls throw as a dropped connection does. */
  function flakyFetch(failures: number) {
    let calls = 0;
    const request = (async () => {
      calls++;
      if (calls <= failures) throw new TypeError("fetch failed", { cause: new Error("ETIMEDOUT") });
      return new Response(JSON.stringify({ output: [] }));
    }) as unknown as typeof fetch;
    return { request, calls: () => calls };
  }

  it("tries once more and logs the cause", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { request, calls } = flakyFetch(1);
    const provider = openAiResponsesProvider({ apiKey: "k", model: "m", fetch: request });
    expect(await provider.turn({ system: "S", tools: TOOLS, messages: [] })).toEqual({
      ok: true,
      calls: [],
    });
    expect(calls()).toBe(2);
    expect(log).toHaveBeenCalledWith("model provider unreachable (try 1): Error: ETIMEDOUT");
    log.mockRestore();
  });

  it("gives up after the second failure", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { request, calls } = flakyFetch(5);
    const provider = openAiResponsesProvider({ apiKey: "k", model: "m", fetch: request });
    expect(await provider.turn({ system: "S", tools: TOOLS, messages: [] })).toEqual({
      ok: false,
      error: "The model's provider cannot be reached.",
    });
    expect(calls()).toBe(2);
    log.mockRestore();
  });
});

describe("an answer that is not whole", () => {
  const asked = { system: "S", tools: TOOLS, messages: [] };
  const anthropic = (reply: unknown) =>
    anthropicProvider({ apiKey: "k", model: "m", fetch: fakeFetch(reply).request }).turn(asked);
  const openAi = (reply: unknown) =>
    openAiResponsesProvider({ apiKey: "k", model: "m", fetch: fakeFetch(reply).request }).turn(
      asked,
    );
  const compatible = (reply: unknown) =>
    compatibleProvider({
      provider: "local",
      model: "m",
      baseUrl: "http://localhost:11434/v1",
      fetch: fakeFetch(reply).request,
    }).turn(asked);

  it("is refused when it was cut off, with the tool call it was writing", async () => {
    const cut = { ok: false, error: expect.stringMatching(/cut off at its length limit/) };
    const half = { type: "tool_use", id: "t", name: "find", input: {} };
    expect(await anthropic({ content: [half], stop_reason: "max_tokens" })).toEqual(cut);
    expect(
      await openAi({
        status: "incomplete",
        incomplete_details: { reason: "max_output_tokens" },
        output: [],
      }),
    ).toEqual(cut);
    expect(
      await compatible({ choices: [{ finish_reason: "length", message: { content: "Half an" } }] }),
    ).toEqual(cut);
  });

  it("says that the model declined, however its provider puts it", async () => {
    const declined = { ok: false, error: "The model declined to answer this." };
    expect(await anthropic({ content: [], stop_reason: "refusal" })).toEqual(declined);
    expect(
      await openAi({
        status: "completed",
        output: [{ type: "message", content: [{ type: "refusal", refusal: "No." }] }],
      }),
    ).toEqual(declined);
    expect(
      await openAi({ status: "incomplete", incomplete_details: { reason: "content_filter" } }),
    ).toEqual(declined);
    expect(await compatible({ choices: [{ message: { refusal: "No." } }] })).toEqual(declined);
  });
});

describe("a photo the person gives", () => {
  const photo = { mediaType: "image/jpeg", data: "AAAA" } as const;
  const messages = [{ role: "user", text: "Put these openings in.", images: [photo] }] as const;
  const url = "data:image/jpeg;base64,AAAA";

  it("goes before the words, in each provider's own shape", async () => {
    const anthropic = fakeFetch({ content: [{ type: "text", text: "ok" }] });
    await anthropicProvider({ apiKey: "k", model: "m", fetch: anthropic.request }).turn({
      system: "S",
      tools: [],
      messages,
    });
    expect(anthropic.requests[0]?.body.messages).toEqual([
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAAA" } },
          { type: "text", text: "Put these openings in." },
        ],
      },
    ]);

    const responses = fakeFetch({ output: [] });
    await openAiResponsesProvider({ apiKey: "k", model: "m", fetch: responses.request }).turn({
      system: "S",
      tools: [],
      messages,
    });
    expect(responses.requests[0]?.body.input).toEqual([
      {
        role: "user",
        content: [
          { type: "input_image", image_url: url },
          { type: "input_text", text: "Put these openings in." },
        ],
      },
    ]);

    const compatible = fakeFetch({ choices: [{ message: { content: "ok" } }] });
    await compatibleProvider({
      provider: "local",
      model: "m",
      baseUrl: "http://localhost:11434/v1",
      fetch: compatible.request,
    }).turn({ system: "S", tools: [], messages });
    expect(compatible.requests[0]?.body.messages).toEqual([
      { role: "system", content: "S" },
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url } },
          { type: "text", text: "Put these openings in." },
        ],
      },
    ]);
  });
});
