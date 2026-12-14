/**
 * The editor's command bar (docs/architecture/llm-tools.md, ADR-0007, ADR-0014): one
 * instruction from the identified person, answered by a configured language model that may
 * use the same tools MCP clients get. The server knows the model and the person's words, so
 * it records them itself instead of trusting the model to state them.
 */
import type { FeatureQuery, Result } from "@epsq/core";
import type { Hono } from "hono";
import { type WriteGuard, writer } from "../http.ts";
import type { ChatProvider, Message, ToolResult } from "../model-providers.ts";
import { GUIDE } from "./guide.ts";
import { isRecord, type Tool } from "./tool.ts";
import type { ToolFile } from "./tools/export.ts";

/** What happened while answering, for the person to see. */
export interface Step {
  readonly tool: string;
  readonly ok: boolean;
  /** The tool's answer when it failed, or the change set a writing tool opened. */
  readonly error?: string;
  readonly changeSet?: string;
  /** What a search found and the query as read, for the editor to select the features. */
  readonly found?: { readonly total: number; readonly more?: true; readonly query: FeatureQuery };
  /** The features the tool's answer names, by objectid, for the editor to link to them. */
  readonly features?: readonly string[];
  /** A file the tool made, for the person to save; the model is told only its name. */
  readonly file?: ToolFile;
}

/** Most selected features named to the model; it can find or explain the rest. */
export const SELECTION_NAMED = 100;

const SYSTEM =
  `You help a person with their city model in EPSq. ${GUIDE} Answer briefly in plain ` +
  "language, in short paragraphs or lists, naming features by their objectid. The request " +
  "ends with what is selected in the editor: the selection, or the selected features, are " +
  "those. Asked what you can do, say it in a few lines with an example each: find, count " +
  "and sum up features by class, name, attributes, volume or area; explain a feature or a " +
  "class; check completeness and geometry; prepare a draft that sets or clears attributes, " +
  "adds buildings, areas, trees or objects, corrects a roof, splits or merges parts, changes " +
  "a construction's class, removes features or groups them, and undo its steps.";
/** Tool rounds per instruction, so a confused model cannot loop for ever. */
const MAX_ROUNDS = 8;
/** Arguments the server fills in for the command bar; the model need not give them. */
const SERVER_ARGS = ["model", "instruction"];

/** Answer one instruction with `provider`, letting it use `tools`. */
export async function converse(input: {
  readonly provider: ChatProvider;
  readonly tools: readonly Tool[];
  readonly instruction: string;
  /** The objectids selected in the editor, which the instruction may call the selection. */
  readonly selection: readonly string[];
}): Promise<
  { ok: true; reply: string; steps: Step[] } | { ok: false; error: string; steps: Step[] }
> {
  const { provider, tools, instruction, selection } = input;
  const specs = tools.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: withoutServerArgs(t.inputSchema),
  }));
  const messages: Message[] = [{ role: "user", text: withSelection(instruction, selection) }];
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
        tool?.access === "draft"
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
      const found = outcome.ok ? foundIn(outcome.value) : undefined;
      const features = outcome.ok ? featuresNamedIn(outcome.value) : [];
      const file = outcome.ok ? fileIn(outcome.value) : undefined;
      steps.push({
        tool: call.name,
        ok: outcome.ok,
        ...(outcome.ok ? {} : { error: outcome.error }),
        ...(changeSet === undefined ? {} : { changeSet }),
        ...(found === undefined ? {} : { found }),
        ...(features.length === 0 ? {} : { features }),
        ...(file === undefined ? {} : { file }),
      });
      results.push({
        id: call.id,
        content: outcome.ok ? JSON.stringify(forModel(outcome.value, file)) : outcome.error,
        isError: !outcome.ok,
      });
    }
    messages.push({ role: "tool", results });
  }
  return { ok: false, error: `The model did not finish within ${MAX_ROUNDS} tool rounds.`, steps };
}

/** The person's words, then what they have selected, as the model is asked them. */
export function withSelection(instruction: string, selection: readonly string[]): string {
  if (selection.length === 0) return `${instruction}\n\nNothing is selected in the editor.`;
  const named = selection.slice(0, SELECTION_NAMED).join(", ");
  const rest = selection.length - SELECTION_NAMED;
  const count = selection.length === 1 ? "1 feature" : `${selection.length} features`;
  return `${instruction}\n\nSelected in the editor: ${count}, ${named}${rest > 0 ? ` and ${rest} more` : ""}.`;
}

/** A search's total and query as read, when `value` is what the find tool answers. */
function foundIn(value: unknown): Step["found"] {
  if (!isRecord(value) || typeof value.total !== "number" || !isRecord(value.query)) {
    return undefined;
  }
  const query = value.query as FeatureQuery;
  return { total: value.total, ...(value.more === true ? { more: true } : {}), query };
}

/** The objectids a tool's answer names: the feature it explains, the features it lists. */
function featuresNamedIn(value: unknown): string[] {
  if (!isRecord(value)) return [];
  const listed = Array.isArray(value.features) ? value.features : [];
  return [
    ...new Set(
      [value, ...listed].flatMap((f) =>
        isRecord(f) && typeof f.objectid === "string" ? [f.objectid] : [],
      ),
    ),
  ];
}

/** The file a tool's answer holds, as `export` makes it. */
function fileIn(value: object): ToolFile | undefined {
  const file = (value as { file?: unknown }).file;
  return isRecord(file) &&
    typeof file.name === "string" &&
    typeof file.content === "string" &&
    (file.type === "text/csv" || file.type === "application/geo+json")
    ? { name: file.name, type: file.type, content: file.content }
    : undefined;
}

/** A tool's answer as the model reads it: a file by its name, as the person gets it. */
function forModel(value: object, file: ToolFile | undefined): object {
  return file === undefined
    ? value
    : { ...value, file: { name: file.name, offered: "The person can save it from your answer." } };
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
      isRecord(body) && typeof body.instruction === "string" ? body.instruction.trim() : "";
    if (instruction === "") return c.json({ error: "Say what you want done." }, 400);
    const selection = isRecord(body) && Array.isArray(body.selection) ? body.selection : [];
    if (!selection.every((id) => typeof id === "string" && id !== "")) {
      return c.json({ error: "The selection lists features by objectid." }, 400);
    }
    const now = model();
    if (!now?.ok) return c.json({ error: now?.error ?? "No language model is set up." }, 409);
    const answer = await converse({ provider: now.value, tools, instruction, selection });
    return answer.ok ? c.json(answer) : c.json({ error: answer.error, steps: answer.steps }, 502);
  });
}
