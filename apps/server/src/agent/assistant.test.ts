import { describe, expect, it } from "vitest";
import type { ChatProvider } from "../model-providers.ts";
import {
  ANSWER_CHARACTERS,
  converse,
  EXCHANGES,
  SELECTION_NAMED,
  withContext,
} from "./assistant.ts";
import { PHOTOS, readAsked } from "./assistant-route.ts";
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

  it("continues the conversation from the earlier exchanges, telling each step as it is done", async () => {
    const { provider, seen } = scripted([
      { ok: true, calls: [{ id: "1", name: "find", args: {} }] },
      { ok: true, text: "Three.", calls: [] },
    ]);
    const told: unknown[] = [];
    await converse({
      provider,
      tools: [tool("find", true)],
      instruction: "And how many?",
      selection: [],
      history: [{ question: "Which have no roof?", reply: "B1, B2 and B3." }],
      onStep: (step) => told.push(step),
    });
    expect(seen[0]?.messages.slice(0, 2)).toEqual([
      { role: "user", text: "Which have no roof?" },
      { role: "assistant", text: "B1, B2 and B3.", calls: [] },
    ]);
    expect(told).toEqual([{ tool: "find", ok: true }]);
  });

  it("cuts a long tool answer to what the model reads, and says so", async () => {
    const long: Tool = {
      ...tool("sql", true),
      call: async () => ({ ok: true, value: { text: "x".repeat(ANSWER_CHARACTERS * 2) } }),
    };
    const { provider, seen } = scripted([
      { ok: true, calls: [{ id: "1", name: "sql", args: {} }] },
    ]);
    await converse({ provider, tools: [long], instruction: "All", selection: [] });
    const sent = seen[1]?.messages.at(-1);
    if (sent?.role !== "tool") throw new Error("the tool's answer was not sent back");
    const [result] = sent.results;
    expect(result?.content.length).toBeLessThan(ANSWER_CHARACTERS + 200);
    expect(result?.content).toMatch(/The answer was cut at 40,000 of [\d,]+ characters/);
  });

  it("stops between rounds once the person stops waiting", async () => {
    const stopped = new AbortController();
    const { provider } = scripted([{ ok: true, calls: [{ id: "1", name: "find", args: {} }] }]);
    const answer = await converse({
      provider,
      tools: [tool("find", true)],
      instruction: "Count",
      selection: [],
      onStep: () => stopped.abort(),
      signal: stopped.signal,
    });
    expect(answer).toEqual({ ok: false, error: "Stopped.", steps: [{ tool: "find", ok: true }] });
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
    const { provider } = scripted(Array.from({ length: 30 }, () => loop));
    const answer = await converse({
      provider,
      tools: [],
      instruction: "?",
      selection: [],
    });
    expect(answer).toMatchObject({
      ok: false,
      error: "The model did not finish within 25 tool rounds.",
    });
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

  it("gives the editor what the model selected and checked, and a draft only a writing tool made", async () => {
    const query = { objectids: ["B1"] };
    const selector: Tool = {
      ...tool("select", true),
      call: async () => ({ ok: true, value: { selected: { query, total: 1 } } }),
    };
    const reader: Tool = {
      ...tool("drafts", true),
      call: async () => ({ ok: true, value: { changeSet: { id: "cs-9" } } }),
    };
    const checker: Tool = {
      ...tool("check", true),
      call: async () => ({ ok: true, value: { checked: 763, withFindings: 102, features: [] } }),
    };
    const { provider } = scripted([
      {
        ok: true,
        calls: [
          { id: "1", name: "select", args: {} },
          { id: "2", name: "drafts", args: {} },
          { id: "3", name: "propose", args: {} },
          { id: "4", name: "check", args: {} },
        ],
      },
    ]);
    const answer = await converse({
      provider,
      tools: [selector, reader, tool("propose", false), checker],
      instruction: "?",
      selection: [],
    });
    expect(answer.steps).toEqual([
      { tool: "select", ok: true, selected: { total: 1, query } },
      { tool: "drafts", ok: true },
      { tool: "propose", ok: true, changeSet: "cs-1" },
      { tool: "check", ok: true, checked: { features: 763, withFindings: 102 } },
    ]);
  });

  it("gives the editor the query that selects what a geometry check found something in", async () => {
    const checker: Tool = {
      ...tool("check", true),
      call: async () => ({
        ok: true,
        value: {
          checked: 3,
          withFindings: 2,
          features: [
            { objectid: "B1", findings: { "geometry.planarity": 1 } },
            { objectid: "B3", findings: { "geometry.closed": 2 } },
          ],
        },
      }),
    };
    const { provider } = scripted([{ ok: true, calls: [{ id: "1", name: "check", args: {} }] }]);
    const answer = await converse({ provider, tools: [checker], instruction: "?", selection: [] });
    expect(answer.steps[0]?.checked).toEqual({
      features: 3,
      withFindings: 2,
      flagged: { objectids: ["B1", "B3"] },
    });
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

  it("shows the model the photos given with the request, and only with it", async () => {
    const { provider, seen } = scripted([]);
    const image = { mediaType: "image/jpeg", data: "AAAA" } as const;
    await converse({
      provider,
      tools: [],
      instruction: "Put in the openings",
      selection: [],
      photos: [{ name: "gable.jpg", width: 1200, height: 1800, image }],
      history: [{ question: "Which wall?", reply: "W1." }],
    });
    expect(seen[0]?.messages.map((m) => (m.role === "user" ? m.images : undefined))).toEqual([
      undefined,
      undefined,
      [image],
    ]);
  });

  it("hands the tools the photos given with the request", async () => {
    const image = { mediaType: "image/jpeg", data: "AAAA" } as const;
    const photo = { name: "gable.jpg", width: 1200, height: 1800, image };
    let given: unknown;
    const propose: Tool = {
      ...tool("propose", false),
      call: async (_, photos) => {
        given = photos;
        return { ok: true, value: {} };
      },
    };
    const { provider } = scripted([
      { ok: true, calls: [{ id: "1", name: "propose", args: { photos: "forged" } }] },
    ]);
    await converse({
      provider,
      tools: [propose],
      instruction: "Put in the openings",
      selection: [],
      photos: [photo],
    });
    expect(given).toEqual([photo]);
  });
});

describe("withContext", () => {
  it("says when nothing is selected", () => {
    expect(withContext("Which?", [], undefined)).toBe(
      "Which?\n\nNothing is selected in the editor.",
    );
  });

  it("names one feature, and counts those past the ones it names", () => {
    expect(withContext("This?", ["B1"], undefined)).toBe(
      "This?\n\nSelected in the editor: 1 feature, B1.",
    );
    const many = Array.from({ length: SELECTION_NAMED + 2 }, (_, i) => `B${i}`);
    expect(withContext("These?", many, undefined)).toMatch(
      /: 102 features, B0, .*, B99 and 2 more\.$/,
    );
  });

  it("names the photos given, with their size, for the model to read pixels in", () => {
    expect(
      withContext("Put them in", [], undefined, [{ name: "a.jpg", width: 800, height: 600 }]),
    ).toBe(
      "Put them in\n\nNothing is selected in the editor. Photos given with this request, by " +
        "number: 1. a.jpg (800 × 600 px).",
    );
  });

  it("names the draft open in the editor, for the model to continue", () => {
    expect(withContext("And the tree", [], "cs-7")).toMatch(
      /The draft change set cs-7 is open in the editor: .* with changeSet\.$/,
    );
  });
});

describe("readAsked", () => {
  it("reads the instruction, the selection, the open draft and the earlier exchanges", () => {
    expect(
      readAsked({
        instruction: " And their heights? ",
        selection: ["B1"],
        changeSet: "cs-1",
        history: [{ question: "Which have no roof?", reply: "B1.", extra: 1 }],
      }),
    ).toEqual({
      ok: true,
      value: {
        instruction: "And their heights?",
        selection: ["B1"],
        changeSet: "cs-1",
        photos: [],
        history: [{ question: "Which have no roof?", reply: "B1." }],
      },
    });
  });

  it("reads the photos given with the question", () => {
    const photo = {
      name: "gable-end.jpg",
      type: "image/jpeg",
      data: "AAAA",
      width: 1200,
      height: 1800,
    };
    expect(readAsked({ instruction: "Put these in", photos: [photo] })).toMatchObject({
      ok: true,
      value: {
        photos: [
          {
            name: "gable-end.jpg",
            width: 1200,
            height: 1800,
            image: { mediaType: "image/jpeg", data: "AAAA" },
          },
        ],
      },
    });
    expect(readAsked({ instruction: "Hi", photos: [{ ...photo, type: "image/tiff" }] })).toEqual({
      ok: false,
      error: "Each photo is a JPEG, PNG or WebP image with its name and size.",
    });
    expect(readAsked({ instruction: "Hi", photos: Array(PHOTOS + 1).fill(photo) })).toEqual({
      ok: false,
      error: `A question takes at most ${PHOTOS} photos.`,
    });
  });

  it("refuses an empty instruction, a history too long and an exchange without its reply", () => {
    expect(readAsked({ instruction: " " })).toEqual({
      ok: false,
      error: "Say what you want done.",
    });
    const long = Array.from({ length: EXCHANGES + 1 }, () => ({ question: "q", reply: "r" }));
    expect(readAsked({ instruction: "Hi", history: long })).toMatchObject({ ok: false });
    expect(readAsked({ instruction: "Hi", history: [{ question: "q" }] })).toEqual({
      ok: false,
      error: `history lists at most ${EXCHANGES} earlier questions with their replies.`,
    });
  });
});
