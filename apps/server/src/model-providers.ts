/**
 * The language models EPSq can ask, each behind its provider's own API: Anthropic's Messages
 * API, OpenAI's Responses API, and the Chat Completions API of compatible servers (ADR-0007).
 * A provider's failure, refusal or unfinished answer is a value that says so in words.
 */
import { isRecord } from "./agent/tool.ts";

/** A conversation turn in a provider-neutral shape. */
export type Message =
  | { readonly role: "user"; readonly text: string; readonly images?: readonly Image[] }
  | { readonly role: "assistant"; readonly text?: string; readonly calls: readonly Call[] }
  | { readonly role: "tool"; readonly results: readonly ToolResult[] };

/** An image the person gave with their words, as the providers take it: base64 data. */
export interface Image {
  readonly mediaType: "image/jpeg" | "image/png" | "image/webp";
  readonly data: string;
}

const dataUrl = (image: Image) => `data:${image.mediaType};base64,${image.data}`;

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
    /** Aborts the request when the person stops waiting. */
    readonly signal?: AbortSignal;
  }): Promise<{ ok: true; text?: string; calls: Call[] } | { ok: false; error: string }>;
}

/** What a model answered in one turn, or why it gave no answer to use. */
type Turn = Awaited<ReturnType<ChatProvider["turn"]>>;

/** An answer stopped at its length: its text or its tool call may be half there. */
const CUT_SHORT: Turn = {
  ok: false,
  error: "The model's answer was cut off at its length limit: ask for less at a time.",
};
const DECLINED: Turn = { ok: false, error: "The model declined to answer this." };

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
    async turn({ system, messages, tools, signal }) {
      const body = {
        model: config.model,
        // Thinking counts too: too low a limit leaves no room for the answer.
        max_tokens: 16_000,
        // The tools and the guide come first and change little: cached, as is the conversation
        // so far, so each tool round pays only for what it adds.
        cache_control: { type: "ephemeral" },
        system,
        tools: tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.inputSchema,
        })),
        messages: messages.map((m) =>
          m.role === "user"
            ? {
                role: "user",
                content:
                  m.images === undefined
                    ? m.text
                    : [
                        ...m.images.map((image) => ({
                          type: "image",
                          source: { type: "base64", media_type: image.mediaType, data: image.data },
                        })),
                        { type: "text", text: m.text },
                      ],
              }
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
      const answer = await post(request, {
        url: `${config.baseUrl ?? "https://api.anthropic.com"}/v1/messages`,
        body,
        headers: { "x-api-key": config.apiKey, "anthropic-version": "2023-06-01" },
        signal,
      });
      if (!answer.ok) return answer;
      const stopped = isRecord(answer.value) ? answer.value.stop_reason : undefined;
      if (stopped === "max_tokens" || stopped === "model_context_window_exceeded") return CUT_SHORT;
      if (stopped === "refusal") return DECLINED;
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

/** The Chat Completions API of a compatible server (Ollama, llama.cpp, vLLM). */
export function compatibleProvider(config: {
  readonly provider: string;
  readonly apiKey?: string;
  readonly model: string;
  /** Where it answers, such as `http://localhost:11434/v1`: there is no usual place. */
  readonly baseUrl: string;
  readonly fetch?: Fetch;
}): ChatProvider {
  const request = config.fetch ?? fetch;
  return {
    provider: config.provider,
    model: config.model,
    async turn({ system, messages, tools, signal }) {
      const body = {
        model: config.model,
        tools: tools.map((t) => ({
          type: "function",
          function: { name: t.name, description: t.description, parameters: t.inputSchema },
        })),
        messages: [
          { role: "system", content: system },
          ...messages.flatMap((m): object[] =>
            m.role === "user"
              ? [
                  {
                    role: "user",
                    content:
                      m.images === undefined
                        ? m.text
                        : [
                            ...m.images.map((image) => ({
                              type: "image_url",
                              image_url: { url: dataUrl(image) },
                            })),
                            { type: "text", text: m.text },
                          ],
                  },
                ]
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
      const answer = await post(request, {
        url: `${config.baseUrl}/chat/completions`,
        body,
        headers: config.apiKey === undefined ? {} : { authorization: `Bearer ${config.apiKey}` },
        signal,
      });
      if (!answer.ok) return answer;
      const choices =
        isRecord(answer.value) && Array.isArray(answer.value.choices) ? answer.value.choices : [];
      const choice = isRecord(choices[0]) ? choices[0] : {};
      const message = isRecord(choice.message) ? choice.message : {};
      if (choice.finish_reason === "length") return CUT_SHORT;
      if (choice.finish_reason === "content_filter" || typeof message.refusal === "string") {
        return DECLINED;
      }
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
    async turn({ system, messages, tools, signal }) {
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
            ? [
                {
                  role: "user",
                  content:
                    m.images === undefined
                      ? m.text
                      : [
                          ...m.images.map((image) => ({
                            type: "input_image",
                            image_url: dataUrl(image),
                          })),
                          { type: "input_text", text: m.text },
                        ],
                },
              ]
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
      const answer = await post(request, {
        url: `${config.baseUrl ?? "https://api.openai.com/v1"}/responses`,
        body,
        headers: { authorization: `Bearer ${config.apiKey}` },
        signal,
      });
      if (!answer.ok) return answer;
      const response = isRecord(answer.value) ? answer.value : {};
      if (response.status === "incomplete") {
        const why = isRecord(response.incomplete_details) ? response.incomplete_details.reason : "";
        return why === "content_filter" ? DECLINED : CUT_SHORT;
      }
      const output = Array.isArray(response.output) ? response.output : [];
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
            if (isRecord(part) && part.type === "refusal") return DECLINED;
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

/** POST JSON and read JSON; provider failures come back as values, in words. */
async function post(
  request: Fetch,
  to: {
    readonly url: string;
    readonly body: unknown;
    readonly headers: Record<string, string>;
    readonly signal: AbortSignal | undefined;
  },
): Promise<{ ok: true; value: unknown } | { ok: false; error: string }> {
  const { url, body, headers, signal } = to;
  // A second try once the network failed: a dropped idle connection or a slow connect.
  for (let attempt = 1; ; attempt++) {
    let response: Response;
    try {
      response = await request(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
        ...(signal === undefined ? {} : { signal }),
      });
    } catch (error) {
      if (signal?.aborted === true) return { ok: false, error: "Stopped." };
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
