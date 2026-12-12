import { describe, expect, it } from "vitest";
import { converse } from "./assistant.ts";
import type { Tool } from "./mcp-tool.ts";
import type { ChatProvider } from "./model-providers.ts";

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

  it("says so when the model gives no answer", async () => {
    const { provider } = scripted([{ ok: true, calls: [] }]);
    expect(await converse({ provider, tools: [], instruction: "?" })).toEqual({
      ok: false,
      error: "The model gave no answer.",
      steps: [],
    });
  });

  it("tells the model about unknown tools and stops a model that never finishes", async () => {
    const loop = { ok: true as const, calls: [{ id: "x", name: "nothing", args: {} }] };
    const { provider } = scripted(Array.from({ length: 20 }, () => loop));
    const answer = await converse({
      provider,
      tools: [],
      instruction: "?",
    });
    expect(answer.ok).toBe(false);
    expect(answer.steps[0]).toEqual({
      tool: "nothing",
      ok: false,
      error: "There is no tool nothing.",
    });
  });
});
