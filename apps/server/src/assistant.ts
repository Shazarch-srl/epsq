/**
 * The editor's command bar (docs/architecture/llm-tools.md, ADR-0007, ADR-0014): one
 * instruction from the identified person, answered by a configured language model that may
 * use the same tools MCP clients get. The server knows the model and the person's words, so
 * it records them itself instead of trusting the model to state them.
 */
import type { Result } from "@epsq/core";
import type { Hono } from "hono";
import { type WriteGuard, writer } from "./http.ts";
import { isRecord, type Tool } from "./mcp-tool.ts";
import type { ChatProvider, Message, ToolResult } from "./model-providers.ts";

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

/** Answer one instruction with `provider`, letting it use `tools`. */
export async function converse(input: {
  readonly provider: ChatProvider;
  readonly tools: readonly Tool[];
  readonly instruction: string;
}): Promise<
  { ok: true; reply: string; steps: Step[] } | { ok: false; error: string; steps: Step[] }
> {
  const { provider, tools, instruction } = input;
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
    if (turn.calls.length === 0) {
      return turn.text === undefined
        ? { ok: false, error: "The model gave no answer.", steps }
        : { ok: true, reply: turn.text, steps };
    }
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
          : await tool.call(args);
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

/**
 * Mount the command bar: GET /assistant says whether a model answers and, when its settings
 * cannot be used, why not; POST /assistant runs one instruction with `tools`. The model is read
 * at each request, as the person may change it while the server runs.
 */
export function routeAssistant(
  app: Hono,
  deps: {
    /** The model now, or why the settings name none that can be asked; undefined without one. */
    readonly model: () => Result<ChatProvider, string> | undefined;
    readonly tools: readonly Tool[];
    readonly guard: WriteGuard;
  },
) {
  const { model, tools, guard } = deps;
  app.get("/assistant", (c) => {
    const now = model();
    if (now === undefined) return c.json({ available: false });
    if (!now.ok) return c.json({ available: false, reason: now.error });
    return c.json({ available: true, provider: now.value.provider, model: now.value.model });
  });
  app.post("/assistant", async (c) => {
    const { refused } = writer(c, guard);
    if (refused !== undefined) return refused;
    const body: unknown = await c.req.json().catch(() => undefined);
    const instruction =
      typeof body === "object" &&
      body !== null &&
      "instruction" in body &&
      typeof body.instruction === "string"
        ? body.instruction.trim()
        : "";
    if (instruction === "") return c.json({ error: "Say what you want done." }, 400);
    const now = model();
    if (!now?.ok) return c.json({ error: now?.error ?? "No language model is set up." }, 409);
    const answer = await converse({ provider: now.value, tools, instruction });
    return answer.ok ? c.json(answer) : c.json({ error: answer.error, steps: answer.steps }, 502);
  });
}
