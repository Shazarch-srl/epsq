import { describe, expect, it, vi } from "vitest";
import {
  anthropicProvider,
  type ChatProvider,
  converse,
  openAiProvider,
  openAiResponsesProvider,
} from "./assistant.ts";
import type { Tool } from "./mcp-tool.ts";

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

describe("openAiProvider", () => {
  it("speaks Chat Completions, to OpenAI or a compatible local server", async () => {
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
    const provider = openAiProvider({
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

describe("converse", () => {
  /** A provider that plays back `turns`, recording what it was sent. */
  function scripted(turns: Awaited<ReturnType<ChatProvider["turn"]>>[]) {
    const seen: Parameters<ChatProvider["turn"]>[0][] = [];
    const provider: ChatProvider = {
      provider: "test",
      model: "m1",
      turn: async (input) => {
        seen.push(structuredClone(input));
        return turns.shift() ?? { ok: true, text: "done", calls: [] };
      },
    };
    return { provider, seen };
  }
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const tool = (name: string, readOnly: boolean): Tool => ({
    name,
    title: name,
    description: name,
    readOnly,
    inputSchema: {
      type: "object",
      required: ["model", "instruction", "intent"],
      properties: { model: {}, instruction: {}, intent: {} },
    },
    call: async (args) => {
      calls.push({ name, args });
      return readOnly
        ? { ok: true, value: { total: 3 } }
        : { ok: true, value: { changeSet: { id: "cs-1" } } };
    },
  });

  it("runs tool calls, fills in the model and the person's words, and returns the reply", async () => {
    const { provider, seen } = scripted([
      {
        ok: true,
        calls: [
          { id: "1", name: "find", args: { class: "Building" } },
          { id: "2", name: "propose", args: { intent: "x", instruction: "made up" } },
        ],
      },
      { ok: true, text: "Drafted.", calls: [] },
    ]);
    const answer = await converse({
      provider,
      tools: [tool("find", true), tool("propose", false)],
      instruction: "Set roof types",
      person: "Ada",
      headers: new Headers(),
    });
    expect(answer).toEqual({
      ok: true,
      reply: "Drafted.",
      steps: [
        { tool: "find", ok: true },
        { tool: "propose", ok: true, changeSet: "cs-1" },
      ],
    });
    expect(calls.at(-1)?.args).toEqual({
      intent: "x",
      instruction: "Set roof types",
      model: { provider: "test", id: "m1" },
    });
    expect(seen[0]?.tools[1]?.inputSchema).toEqual({
      type: "object",
      required: ["intent"],
      properties: { intent: {} },
    });
    expect(seen[1]?.messages.at(-1)).toEqual({
      role: "tool",
      results: [
        { id: "1", content: '{"total":3}', isError: false },
        { id: "2", content: '{"changeSet":{"id":"cs-1"}}', isError: false },
      ],
    });
  });

  it("tells the model about unknown tools and stops a model that never finishes", async () => {
    const loop = { ok: true as const, calls: [{ id: "x", name: "nothing", args: {} }] };
    const { provider } = scripted(Array.from({ length: 20 }, () => loop));
    const answer = await converse({
      provider,
      tools: [],
      instruction: "?",
      person: "Ada",
      headers: new Headers(),
    });
    expect(answer.ok).toBe(false);
    expect(answer.steps[0]).toEqual({
      tool: "nothing",
      ok: false,
      error: "There is no tool nothing.",
    });
  });
});
