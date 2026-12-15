import { createRegistry } from "@epsq/schema";
import { NO_PROFILE } from "@epsq/validation";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.ts";
import type { Editing } from "../editing.ts";
import type { ReadStore } from "../reads.ts";

const build = createRegistry({
  classes: [
    {
      name: "x:Thing",
      isAbstract: false,
      isTopLevel: true,
      properties: [{ name: "size", namespace: "x" }],
    },
  ],
});
if (!build.ok) throw new Error("fixture registry");

const found: unknown[] = [];
const store = {
  registry: build.registry,
  profile: NO_PROFILE,
  countByClass: async () => [{ className: "x:Thing", count: 3 }],
  findFeatures: async (query) => {
    found.push(query);
    return {
      total: 3,
      features: ["T1", "T2"].map((objectid, i) => ({ id: i + 1, objectid, className: "x:Thing" })),
    };
  },
  surfaces: async () => undefined,
  shell: async () => undefined,
} as Partial<ReadStore> as ReadStore;

/** The parts of JSON-RPC answers these tests read. */
interface Answer {
  readonly result: {
    readonly protocolVersion?: string;
    readonly serverInfo?: { readonly name: string };
    readonly tools: readonly { readonly name: string }[];
    readonly structuredContent?: unknown;
    readonly isError?: boolean;
    readonly content: readonly { readonly text: string }[];
  };
  readonly error: { readonly code: number };
}

/** POST one JSON-RPC message to /mcp. */
async function rpc(app: ReturnType<typeof createApp>, message: object, headers = {}) {
  const response = await app.request("/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(message),
  });
  return {
    status: response.status,
    body: (response.status === 202 ? undefined : await response.json()) as Answer,
  };
}

const readOnly = createApp({ version: "test", store });
const call = (name: string, args: object) => ({
  jsonrpc: "2.0",
  id: 9,
  method: "tools/call",
  params: { name, arguments: args },
});

describe("MCP endpoint", () => {
  it("agrees on a protocol version it speaks, else offers its newest", async () => {
    const known = await rpc(readOnly, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {} },
    });
    expect(known.body.result.protocolVersion).toBe("2025-06-18");
    expect(known.body.result.serverInfo?.name).toBe("epsq");
    const unknown = await rpc(readOnly, {
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: { protocolVersion: "1999-01-01" },
    });
    expect(unknown.body.result.protocolVersion).toBe("2025-11-25");
  });

  it("accepts notifications without answering", async () => {
    const answer = await rpc(readOnly, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(answer.status).toBe(202);
  });

  it("answers JSON-RPC errors for unknown methods and malformed messages", async () => {
    expect(
      (await rpc(readOnly, { jsonrpc: "2.0", id: 3, method: "completion/complete" })).body.error
        .code,
    ).toBe(-32601);
    expect((await rpc(readOnly, [{ jsonrpc: "2.0", id: 4, method: "ping" }])).body.error.code).toBe(
      -32600,
    );
    expect((await rpc(readOnly, { jsonrpc: "2.0", id: 5, method: "ping" })).body.result).toEqual(
      {},
    );
  });

  it("refuses requests from pages on other origins", async () => {
    const answer = await rpc(
      readOnly,
      { jsonrpc: "2.0", id: 6, method: "ping" },
      { origin: "https://evil.example", host: "localhost:4310" },
    );
    expect(answer.status).toBe(403);
  });

  it("lists the read tools, and the draft tools only where editing is possible", async () => {
    const names = async (app: ReturnType<typeof createApp>) =>
      (await rpc(app, { jsonrpc: "2.0", id: 7, method: "tools/list" })).body.result.tools.map(
        (t) => t.name,
      );
    const read = ["overview", "schema", "find", "explain", "aggregate", "check", "export", "sql"];
    expect(await names(readOnly)).toEqual(read);
    const editing = {} as Editing;
    expect(await names(createApp({ version: "test", store, editing }))).toEqual([
      ...read,
      "drafts",
      "propose",
      "undo",
      "map_import",
    ]);
    const onReadOnlyDatabase = createApp({ version: "test", store, editing, readOnly: "replica" });
    expect(await names(onReadOnlyDatabase)).toEqual([...read, "drafts"]);
  });

  it("finds features of a class named by its local name", async () => {
    const answer = await rpc(readOnly, call("find", { class: "thing" }));
    expect(answer.body.result.structuredContent).toEqual({
      class: "x:Thing",
      label: "Thing",
      query: { className: "x:Thing" },
      total: 3,
      offset: 0,
      features: [
        { objectid: "T1", class: "x:Thing" },
        { objectid: "T2", class: "x:Thing" },
      ],
    });
  });

  it("finds by text, attribute conditions and a box together", async () => {
    const where = [{ property: "x:size", op: ">", value: "2" }];
    await rpc(readOnly, call("find", { text: "T", where, bbox: [0, 0, 10, 10] }));
    expect(found.at(-1)).toEqual({ text: "T", where, area: { bbox: [0, 0, 10, 10] } });
    const wrong = await rpc(readOnly, call("find", { where: [{ property: "size", op: "=" }] }));
    expect(wrong.body.result.content[0]?.text).toMatch(/qualified name/);
  });

  it("reads empty optional arguments as not given", async () => {
    const answer = await rpc(readOnly, call("find", { class: "", text: null }));
    expect(answer.body.result.isError).toBeUndefined();
    expect(found.at(-1)).toEqual({});
    expect(answer.body.result.structuredContent).toMatchObject({ query: {}, total: 3 });
  });

  it("returns tool errors the model can act on", async () => {
    const answer = await rpc(readOnly, call("find", { class: "x:Nothing" }));
    expect(answer.body.result.isError).toBe(true);
    expect(answer.body.result.content[0]?.text).toMatch(/not a registered class/);
  });

  it("explains a feature with what it contains, by objectid", async () => {
    const surface = (id: number, objectid: string, className: string) => ({
      id,
      name: "x:boundary",
      qualifiers: [],
      reference: {
        kind: "feature" as const,
        relation: "contains" as const,
        feature: { id, objectid, className },
      },
      children: [],
    });
    const app = createApp({
      version: "test",
      store: {
        ...store,
        getFeature: async () => ({
          id: 7,
          objectid: "P1",
          className: "x:Thing",
          ancestors: [],
          provenance: {},
          properties: [surface(8, "R1", "x:Roof"), surface(9, "W1", "x:Wall")],
        }),
      } as ReadStore,
      editing: {
        history: async () => ({ ok: true, value: [{ id: 7, creationDate: "2026-01-01" }] }),
      } as Partial<Editing> as Editing,
    });
    const answer = await rpc(app, call("explain", { objectid: "P1" }));
    expect(answer.body.result.structuredContent).toMatchObject({
      class: "x:Thing",
      properties: [
        { name: "x:boundary", feature: "R1", class: "x:Roof" },
        { name: "x:boundary", feature: "W1", class: "x:Wall" },
      ],
    });
    // Nothing the tools can read as a part: no shape.
    expect(answer.body.result.structuredContent).not.toHaveProperty("shape");
  });

  it("proposes nothing for a request that identifies no person", async () => {
    const app = createApp({ version: "test", store, editing: {} as Editing });
    const answer = await rpc(
      app,
      call("propose", {
        model: { provider: "test", id: "m" },
        instruction: "x",
        intent: "y",
        source: { kind: "manual", title: "z" },
      }),
    );
    expect(answer.body.result.isError).toBe(true);
    expect(answer.body.result.content[0]?.text).toMatch(/No person/);
  });

  it("proposes no value without evidence of where its source states it", async () => {
    const app = createApp({
      version: "test",
      store,
      editing: {} as Editing,
      person: "Cleo Planner",
    });
    const answer = await rpc(
      app,
      call("propose", {
        model: { provider: "test", id: "m" },
        instruction: "Give T1 its size from the register",
        intent: "Sizes from the register",
        source: { kind: "dataset", title: "Register" },
        operations: [
          {
            name: "set-property",
            params: {
              objectids: ["T1"],
              property: "x:size",
              values: [{ type: "core:Code", value: "1" }],
            },
          },
        ],
      }),
    );
    expect(answer.body.result.isError).toBe(true);
    expect(answer.body.result.content[0]?.text).toMatch(/operations\[0\]: give evidence/);
  });
});

describe("MCP resources and prompts", () => {
  /** The result or the error of one request, untyped: each test reads its own parts. */
  const ask = async (method: string, params: object = {}) =>
    (await rpc(readOnly, { jsonrpc: "2.0", id: 1, method, params })).body as unknown as {
      result: unknown;
      error?: { code: number; message: string };
    };

  it("lists the resources whose tools are offered here", async () => {
    // A read-only server has no drafts to list.
    expect((await ask("resources/list")).result).toEqual({
      resources: [expect.objectContaining({ uri: "epsq://overview" })],
    });
    expect((await ask("resources/templates/list")).result).toEqual({
      resourceTemplates: [
        expect.objectContaining({ uriTemplate: "epsq://classes/{class}" }),
        expect.objectContaining({ uriTemplate: "epsq://features/{objectid}" }),
      ],
    });
  });

  it("reads a resource through the tool that answers the same question", async () => {
    const overview = await ask("resources/read", { uri: "epsq://overview" });
    const [content] = (overview.result as { contents: { uri: string; text: string }[] }).contents;
    expect(content?.uri).toBe("epsq://overview");
    expect(JSON.parse(content?.text ?? "")).toMatchObject({
      classes: [{ class: "x:Thing", count: 3 }],
    });
    const thing = await ask("resources/read", { uri: "epsq://classes/Thing" });
    expect(JSON.stringify(thing.result)).toContain("x:Thing");
  });

  it("says when there is no such resource, or its tool refuses", async () => {
    expect((await ask("resources/read", { uri: "epsq://elsewhere" })).error).toEqual({
      code: -32002,
      message: "There is no resource epsq://elsewhere.",
    });
    expect((await ask("resources/read", { uri: "epsq://classes/Nothing" })).error?.code).toBe(
      -32002,
    );
  });

  it("fills in a prompt with what the person names, and refuses one without what it needs", async () => {
    expect(
      ((await ask("prompts/list")).result as { prompts: { name: string }[] }).prompts.map(
        (p) => p.name,
      ),
    ).toEqual(["report", "fill-from-source", "review-draft"]);
    const filled = await ask("prompts/get", {
      name: "fill-from-source",
      arguments: { source: "the 2019 building register", property: "bldg:function" },
    });
    expect(JSON.stringify(filled.result)).toMatch(
      /Using the 2019 building register, fill in bldg:function of the features that lack it/,
    );
    expect((await ask("prompts/get", { name: "review-draft", arguments: {} })).error).toEqual({
      code: -32602,
      message: "The prompt review-draft needs changeSet.",
    });
  });
});

describe("assistant routes", () => {
  const assistant = () => ({
    ok: true as const,
    value: {
      provider: "test",
      model: "m1",
      turn: async () => ({ ok: true as const, text: "Hello.", calls: [] }),
    },
  });

  it("say whether a model is configured", async () => {
    expect(await (await readOnly.request("/assistant")).json()).toEqual({ available: false });
    const app = createApp({ version: "test", store, editing: {} as Editing, assistant });
    expect(await (await app.request("/assistant")).json()).toEqual({
      available: true,
      provider: "test",
      model: "m1",
    });
  });

  it("say why the settings name no model that can be asked", async () => {
    const problem = { ok: false as const, error: "The key for openai is missing." };
    const app = createApp({
      version: "test",
      store,
      editing: {} as Editing,
      assistant: () => problem,
    });
    expect(await (await app.request("/assistant")).json()).toEqual({
      available: false,
      reason: "The key for openai is missing.",
    });
  });

  it("follow the model while the server runs", async () => {
    let model: ReturnType<typeof assistant> | undefined;
    const app = createApp({
      version: "test",
      store,
      editing: {} as Editing,
      assistant: () => model,
      person: "Ada",
    });
    const ask = () =>
      app.request("/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ instruction: "Hi" }),
      });
    const refused = await ask();
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "No language model is set up." });
    model = assistant();
    expect((await ask()).status).toBe(200);
  });

  it("answer an identified person's instruction, and nobody else's", async () => {
    const ask = (named: { person?: string }) =>
      createApp({ version: "test", store, editing: {} as Editing, assistant, ...named }).request(
        "/assistant",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ instruction: "Hi" }),
        },
      );
    expect((await ask({})).status).toBe(401);
    const answered = await ask({ person: "Ada" });
    expect(answered.headers.get("content-type")).toBe("application/x-ndjson");
    expect(await answered.text()).toBe('{"reply":"Hello."}\n');
  });

  it("end the answer with an error when answering fails, rather than leave it open", async () => {
    const failing = () => ({
      ok: true as const,
      value: {
        provider: "test",
        model: "m1",
        turn: async (): Promise<never> => {
          throw new Error("The connection broke.");
        },
      },
    });
    const app = createApp({
      version: "test",
      store,
      editing: {} as Editing,
      assistant: failing,
      person: "Ada",
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const answered = await app.request("/assistant", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instruction: "Hi" }),
    });
    expect(await answered.text()).toBe(
      '{"error":"The server failed while answering; its log says why."}\n',
    );
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it("refuse a selection that is not a list of objectids", async () => {
    const app = createApp({
      version: "test",
      store,
      editing: {} as Editing,
      assistant,
      person: "Ada",
    });
    const answer = await app.request("/assistant", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instruction: "Hi", selection: ["B1", 2] }),
    });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ error: "The selection lists features by objectid." });
  });
});
