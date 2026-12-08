/**
 * The editor's command bar (docs/architecture/llm-tools.md, ADR-0007, ADR-0014): one
 * instruction from the identified person, answered by a configured language model that may
 * use the same tools MCP clients get. The server knows the model and the person's words, so
 * it records them itself instead of trusting the model to state them.
 */
import type { Hono } from "hono";
import { type WriteGuard, writer } from "./http.ts";
import type { Tool } from "./mcp-tool.ts";

/** A conversation turn in a provider-neutral shape. */
export type Message =
  | { readonly role: "user"; readonly text: string }
  | { readonly role: "assistant"; readonly text?: string; readonly calls: readonly Call[] }
  | { readonly role: "tool"; readonly results: readonly ToolResult[] };

export interface Call {
  readonly id: string;
  readonly name: string;
  readonly args: Record<string, unknown>;
}

export interface ToolResult {
  readonly id: string;
  readonly content: string;
  readonly isError: boolean;
}

export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: object;
}

/** A model behind a provider's API. */
export interface ChatProvider {
  readonly provider: string;
  readonly model: string;
  turn(input: {
    readonly system: string;
    readonly messages: readonly Message[];
    readonly tools: readonly ToolSpec[];
  }): Promise<{ ok: true; text?: string; calls: Call[] } | { ok: false; error: string }>;
}

type Fetch = typeof fetch;

/** Anthropic's Messages API. */
export function anthropicProvider(config: {
  readonly apiKey: string;
  readonly model: string;
  readonly baseUrl?: string;
  readonly fetch?: Fetch;
}): ChatProvider {
  const request = config.fetch ?? fetch;
  return {
    provider: "anthropic",
    model: config.model,
    async turn({ system, messages, tools }) {
      const body = {
        model: config.model,
        max_tokens: 4096,
        system,
        tools: tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.inputSchema,
        })),
        messages: messages.map((m) =>
          m.role === "user"
            ? { role: "user", content: m.text }
            : m.role === "assistant"
              ? {
                  role: "assistant",
                  content: [
                    ...(m.text === undefined ? [] : [{ type: "text", text: m.text }]),
                    ...m.calls.map((c) => ({
                      type: "tool_use",
                      id: c.id,
                      name: c.name,
                      input: c.args,
                    })),
                  ],
                }
              : {
                  role: "user",
                  content: m.results.map((r) => ({
                    type: "tool_result",
                    tool_use_id: r.id,
                    content: r.content,
                    is_error: r.isError,
                  })),
                },
        ),
      };
      const answer = await post(
        request,
        `${config.baseUrl ?? "https://api.anthropic.com"}/v1/messages`,
        body,
        {
          "x-api-key": config.apiKey,
          "anthropic-version": "2023-06-01",
        },
      );
      if (!answer.ok) return answer;
      const content =
        isRecord(answer.value) && Array.isArray(answer.value.content) ? answer.value.content : [];
      const text = content
        .filter(
          (b): b is { type: "text"; text: string } =>
            isRecord(b) && b.type === "text" && typeof b.text === "string",
        )
        .map((b) => b.text)
        .join("\n");
      const calls = content.flatMap((b): Call[] =>
        isRecord(b) &&
        b.type === "tool_use" &&
        typeof b.id === "string" &&
        typeof b.name === "string"
          ? [{ id: b.id, name: b.name, args: isRecord(b.input) ? b.input : {} }]
          : [],
      );
      return { ok: true, ...(text === "" ? {} : { text }), calls };
    },
  };
}

/** The Chat Completions API of a compatible local server (Ollama, llama.cpp, vLLM). */
export function openAiProvider(config: {
  readonly provider: string;
  readonly apiKey?: string;
  readonly model: string;
  readonly baseUrl?: string;
  readonly fetch?: Fetch;
}): ChatProvider {
  const request = config.fetch ?? fetch;
  return {
    provider: config.provider,
    model: config.model,
    async turn({ system, messages, tools }) {
      const body = {
        model: config.model,
        tools: tools.map((t) => ({
          type: "function",
          function: { name: t.name, description: t.description, parameters: t.inputSchema },
        })),
        messages: [
          { role: "system", content: system },
          ...messages.flatMap((m) =>
            m.role === "user"
              ? [{ role: "user", content: m.text }]
              : m.role === "assistant"
                ? [
                    {
                      role: "assistant",
                      content: m.text ?? null,
                      ...(m.calls.length === 0
                        ? {}
                        : {
                            tool_calls: m.calls.map((c) => ({
                              id: c.id,
                              type: "function",
                              function: { name: c.name, arguments: JSON.stringify(c.args) },
                            })),
                          }),
                    },
                  ]
                : m.results.map((r) => ({ role: "tool", tool_call_id: r.id, content: r.content })),
          ),
        ],
      };
      const answer = await post(
        request,
        `${config.baseUrl ?? "https://api.openai.com/v1"}/chat/completions`,
        body,
        config.apiKey === undefined ? {} : { authorization: `Bearer ${config.apiKey}` },
      );
      if (!answer.ok) return answer;
      const choices =
        isRecord(answer.value) && Array.isArray(answer.value.choices) ? answer.value.choices : [];
      const message =
        isRecord(choices[0]) && isRecord(choices[0].message) ? choices[0].message : {};
      const calls: Call[] = [];
      for (const c of Array.isArray(message.tool_calls) ? message.tool_calls : []) {
        const fn = isRecord(c) && isRecord(c.function) ? c.function : undefined;
        if (
          !isRecord(c) ||
          typeof c.id !== "string" ||
          fn === undefined ||
          typeof fn.name !== "string"
        )
          continue;
        calls.push({ id: c.id, name: fn.name, args: parseArgs(fn.arguments) });
      }
      const text =
        typeof message.content === "string" && message.content !== "" ? message.content : undefined;
      return { ok: true, ...(text === undefined ? {} : { text }), calls };
    },
  };
}

/**
 * OpenAI's Responses API, which its reasoning models need to use function tools. Nothing is
 * stored at OpenAI (`store: false`): each turn sends the whole conversation again.
 */
export function openAiResponsesProvider(config: {
  readonly apiKey: string;
  readonly model: string;
  readonly baseUrl?: string;
  readonly fetch?: Fetch;
}): ChatProvider {
  const request = config.fetch ?? fetch;
  return {
    provider: "openai",
    model: config.model,
    async turn({ system, messages, tools }) {
      const body = {
        model: config.model,
        instructions: system,
        store: false,
        tools: tools.map((t) => ({
          type: "function",
          name: t.name,
          description: t.description,
          parameters: t.inputSchema,
        })),
        input: messages.flatMap((m): object[] =>
          m.role === "user"
            ? [{ role: "user", content: m.text }]
            : m.role === "assistant"
              ? [
                  ...(m.text === undefined ? [] : [{ role: "assistant", content: m.text }]),
                  ...m.calls.map((c) => ({
                    type: "function_call",
                    call_id: c.id,
                    name: c.name,
                    arguments: JSON.stringify(c.args),
                  })),
                ]
              : m.results.map((r) => ({
                  type: "function_call_output",
                  call_id: r.id,
                  output: r.content,
                })),
        ),
      };
      const answer = await post(
        request,
        `${config.baseUrl ?? "https://api.openai.com/v1"}/responses`,
        body,
        { authorization: `Bearer ${config.apiKey}` },
      );
      if (!answer.ok) return answer;
      const output =
        isRecord(answer.value) && Array.isArray(answer.value.output) ? answer.value.output : [];
      const calls: Call[] = [];
      const texts: string[] = [];
      for (const item of output) {
        if (!isRecord(item)) continue;
        if (
          item.type === "function_call" &&
          typeof item.call_id === "string" &&
          typeof item.name === "string"
        ) {
          calls.push({ id: item.call_id, name: item.name, args: parseArgs(item.arguments) });
        }
        if (item.type === "message" && Array.isArray(item.content)) {
          for (const part of item.content) {
            if (isRecord(part) && part.type === "output_text" && typeof part.text === "string") {
              texts.push(part.text);
            }
          }
        }
      }
      const text = texts.join("");
      return { ok: true, ...(text === "" ? {} : { text }), calls };
    },
  };
}

/** What happened while answering, for the person to see. */
export interface Step {
  readonly tool: string;
  readonly ok: boolean;
  /** The tool's answer when it failed, or the change set a writing tool opened. */
  readonly error?: string;
  readonly changeSet?: string;
}

const SYSTEM =
  "You help a person edit a CityGML 3.0 city model in EPSq. Use find and explain to " +
  "look things up, and propose to prepare changes as a draft change set; you cannot commit, " +
  "the person reviews and commits. Coordinates are in the database CRS, in metres. Answer " +
  "briefly in plain language, naming features by their objectid. Asked what you can do, say " +
  "it in a few lines with an example each: find features by class, name, attributes, volume " +
  "or area, and count them; explain a feature (its attributes, shape and history) or a " +
  "class; prepare a draft that sets or clears attributes, adds buildings from a footprint, " +
  "corrects a roof, splits a part, merges parts, groups features or changes a group's members.";
/** Tool rounds per instruction, so a confused model cannot loop for ever. */
const MAX_ROUNDS = 8;
/** Arguments the server fills in for the command bar; the model need not give them. */
const SERVER_ARGS = ["model", "instruction"];

/** Answer one instruction of `person` with `provider`, letting it use `tools`. */
export async function converse(input: {
  readonly provider: ChatProvider;
  readonly tools: readonly Tool[];
  readonly instruction: string;
  readonly person: string;
  readonly headers: Headers;
}): Promise<
  { ok: true; reply: string; steps: Step[] } | { ok: false; error: string; steps: Step[] }
> {
  const { provider, tools, instruction, headers } = input;
  const specs = tools.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: withoutServerArgs(t.inputSchema),
  }));
  const messages: Message[] = [{ role: "user", text: instruction }];
  const steps: Step[] = [];
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const turn = await provider.turn({ system: SYSTEM, messages, tools: specs });
    if (!turn.ok) return { ok: false, error: turn.error, steps };
    messages.push({
      role: "assistant",
      ...(turn.text === undefined ? {} : { text: turn.text }),
      calls: turn.calls,
    });
    if (turn.calls.length === 0) return { ok: true, reply: turn.text ?? "", steps };
    const results: ToolResult[] = [];
    for (const call of turn.calls) {
      const tool = tools.find((t) => t.name === call.name);
      const args =
        tool?.readOnly === false
          ? {
              ...call.args,
              model: { provider: provider.provider, id: provider.model },
              instruction,
            }
          : call.args;
      const outcome =
        tool === undefined
          ? { ok: false as const, error: `There is no tool ${call.name}.` }
          : await tool.call(args, headers);
      const opened = outcome.ok ? (outcome.value as { changeSet?: unknown }).changeSet : undefined;
      const changeSet = isRecord(opened) && typeof opened.id === "string" ? opened.id : undefined;
      steps.push({
        tool: call.name,
        ok: outcome.ok,
        ...(outcome.ok ? {} : { error: outcome.error }),
        ...(changeSet === undefined ? {} : { changeSet }),
      });
      results.push({
        id: call.id,
        content: outcome.ok ? JSON.stringify(outcome.value) : outcome.error,
        isError: !outcome.ok,
      });
    }
    messages.push({ role: "tool", results });
  }
  return { ok: false, error: `The model did not finish within ${MAX_ROUNDS} tool rounds.`, steps };
}

/** A tool's JSON Schema without the arguments the server supplies. */
function withoutServerArgs(schema: object): object {
  if (!isRecord(schema) || !isRecord(schema.properties)) return schema;
  const properties = Object.fromEntries(
    Object.entries(schema.properties).filter(([k]) => !SERVER_ARGS.includes(k)),
  );
  const required = Array.isArray(schema.required)
    ? schema.required.filter((r) => !SERVER_ARGS.includes(String(r)))
    : undefined;
  return { ...schema, properties, ...(required === undefined ? {} : { required }) };
}

/** POST JSON and read JSON; provider failures come back as values, in words. */
async function post(
  request: Fetch,
  url: string,
  body: unknown,
  headers: Record<string, string>,
): Promise<{ ok: true; value: unknown } | { ok: false; error: string }> {
  // A second try once the network failed: a dropped idle connection or a slow connect.
  for (let attempt = 1; ; attempt++) {
    let response: Response;
    try {
      response = await request(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      });
    } catch (error) {
      // The cause names what failed (ETIMEDOUT, ECONNRESET…); it never holds the key.
      const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
      console.error(`model provider unreachable (try ${attempt}): ${String(cause)}`);
      if (attempt < 2) continue;
      return { ok: false, error: "The model's provider cannot be reached." };
    }
    const value: unknown = await response.json().catch(() => undefined);
    if (response.ok) return { ok: true, value };
    const message =
      isRecord(value) && isRecord(value.error) && typeof value.error.message === "string"
        ? value.error.message
        : `HTTP ${response.status}`;
    return { ok: false, error: `The model's provider refused the request: ${message}` };
  }
}

/** A tool call's arguments, sent as a JSON string; anything else reads as none. */
function parseArgs(json: unknown): Record<string, unknown> {
  try {
    const args: unknown = JSON.parse(typeof json === "string" ? json : "{}");
    return isRecord(args) ? args : {};
  } catch {
    return {};
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Mount the command bar: GET /assistant says whether a model answers, POST /assistant runs one
 * instruction with `tools`. Without `provider` only the GET is mounted.
 */
export function routeAssistant(
  app: Hono,
  deps: {
    readonly provider?: ChatProvider;
    readonly tools: readonly Tool[];
    readonly guard: WriteGuard;
  },
) {
  const { provider, tools, guard } = deps;
  app.get("/assistant", (c) =>
    c.json(
      provider === undefined
        ? { available: false }
        : { available: true, provider: provider.provider, model: provider.model },
    ),
  );
  if (provider === undefined) return;
  app.post("/assistant", async (c) => {
    const { person, refused } = writer(c, guard);
    if (person === undefined) return refused;
    const body: unknown = await c.req.json().catch(() => undefined);
    const instruction =
      typeof body === "object" &&
      body !== null &&
      "instruction" in body &&
      typeof body.instruction === "string"
        ? body.instruction.trim()
        : "";
    if (instruction === "") return c.json({ error: "Say what you want done." }, 400);
    const answer = await converse({
      provider,
      tools,
      instruction,
      person,
      headers: c.req.raw.headers,
    });
    return answer.ok ? c.json(answer) : c.json({ error: answer.error, steps: answer.steps }, 502);
  });
}
