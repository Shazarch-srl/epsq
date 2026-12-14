import { describe, expect, it } from "vitest";
import type { ChatProvider } from "../model-providers.ts";
import { converse, SELECTION_NAMED, withSelection } from "./assistant.ts";
import type { Tool } from "./tool.ts";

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
    access: readOnly ? "read" : "draft",
    name,
    title: name,
    description: name,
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

  it("offers a file a tool made to the person, and tells the model only its name", async () => {
    const file = { name: "roofs.csv", type: "text/csv", content: "objectid\r\nB1\r\n" };
    const exporter: Tool = {
      ...tool("export", true),
      call: async () => ({ ok: true, value: { features: 1, file } }),
    };
    const { provider, seen } = scripted([
      { ok: true, calls: [{ id: "1", name: "export", args: { format: "csv" } }] },
      { ok: true, text: "Here it is.", calls: [] },
    ]);
    const answer = await converse({
      provider,
      tools: [exporter],
      instruction: "Export the roofs",
      selection: [],
    });
    expect(answer).toMatchObject({ ok: true, steps: [{ tool: "export", ok: true, file }] });
    expect(seen[1]?.messages.at(-1)).toEqual({
      role: "tool",
      results: [
        {
          id: "1",
          content: JSON.stringify({
            features: 1,
            file: { name: "roofs.csv", offered: "The person can save it from your answer." },
          }),
          isError: false,
        },
      ],
    });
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
      selection: [],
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
    expect(await converse({ provider, tools: [], instruction: "?", selection: [] })).toEqual({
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
      selection: [],
    });
    expect(answer.ok).toBe(false);
    expect(answer.steps[0]).toEqual({
      tool: "nothing",
      ok: false,
      error: "There is no tool nothing.",
    });
  });

  it("gives the editor what a search found, and links to the features answers name", async () => {
    const query = { className: "bldg:Building" };
    const finder: Tool = {
      ...tool("find", true),
      call: async () => ({
        ok: true,
        value: {
          query,
          total: 120,
          more: true,
          features: [{ objectid: "B1" }, { objectid: "B2" }],
        },
      }),
    };
    const explainer: Tool = {
      ...tool("explain", true),
      call: async () => ({ ok: true, value: { objectid: "B1", class: "bldg:Building" } }),
    };
    const { provider } = scripted([
      {
        ok: true,
        calls: [
          { id: "1", name: "find", args: {} },
          { id: "2", name: "explain", args: {} },
        ],
      },
    ]);
    const answer = await converse({
      provider,
      tools: [finder, explainer],
      instruction: "?",
      selection: [],
    });
    expect(answer.steps).toEqual([
      { tool: "find", ok: true, found: { total: 120, more: true, query }, features: ["B1", "B2"] },
      { tool: "explain", ok: true, features: ["B1"] },
    ]);
  });

  it("asks the model with the selection, and records the person's words alone", async () => {
    const { provider, seen } = scripted([
      { ok: true, calls: [{ id: "1", name: "propose", args: { intent: "x" } }] },
    ]);
    await converse({
      provider,
      tools: [tool("propose", false)],
      instruction: "Flat roofs for the selection",
      selection: ["B1", "B2"],
    });
    expect(seen[0]?.messages[0]).toEqual({
      role: "user",
      text: "Flat roofs for the selection\n\nSelected in the editor: 2 features, B1, B2.",
    });
    expect(calls.at(-1)?.args.instruction).toBe("Flat roofs for the selection");
  });
});

describe("withSelection", () => {
  it("says when nothing is selected", () => {
    expect(withSelection("Which?", [])).toBe("Which?\n\nNothing is selected in the editor.");
  });

  it("names one feature, and counts those past the ones it names", () => {
    expect(withSelection("This?", ["B1"])).toBe("This?\n\nSelected in the editor: 1 feature, B1.");
    const many = Array.from({ length: SELECTION_NAMED + 2 }, (_, i) => `B${i}`);
    expect(withSelection("These?", many)).toMatch(/: 102 features, B0, .*, B99 and 2 more\.$/);
  });
});
