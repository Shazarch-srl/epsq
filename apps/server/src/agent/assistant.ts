/**
 * The editor's assistant (docs/architecture/llm-tools.md, ADR-0007, ADR-0014, ADR-0036): a
 * conversation with the identified person, answered by a configured language model that uses
 * the same tools MCP clients get. The server knows the model and the person's words, so it
 * records them itself instead of trusting the model to state them.
 */
import type { FeatureQuery } from "@epsq/core";
import type { ChatProvider, Image, Message, ToolResult } from "../model-providers.ts";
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
  readonly found?: Found;
  /** What the model selected in the editor, which the editor selects as the step arrives. */
  readonly selected?: Found;
  /** How many features a geometry check read, and those it found something in. */
  readonly checked?: Checked;
  /** The features the tool's answer names, by objectid, for the editor to link to them. */
  readonly features?: readonly string[];
  /** A file the tool made, for the person to save; the model is told only its name. */
  readonly file?: ToolFile;
}

/** How many features a query finds, and the query as read. */
export interface Found {
  readonly total: number;
  readonly more?: true;
  readonly query: FeatureQuery;
}

/**
 * How many features a geometry check read, how many it found something in, and the query
 * that finds those, for the editor to select them whether the model does or not.
 */
export interface Checked {
  readonly features: number;
  readonly withFindings: number;
  readonly flagged?: FeatureQuery;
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
  "adds buildings, areas, trees or objects, adds parts to a building, puts doors and " +
  "windows in a wall, also from a photo of it the person attaches, moves, resizes or removes " +
  "those it has, corrects a roof, splits or merges parts, changes a construction's class, " +
  "removes features or groups them, and undo its steps; select features in the editor. You select with the select tool: asked to select, show or " +
  "highlight features, call it, with the query that finds them or the objectids a check or " +
  "a search named, then say what you selected. Never ask the person to select features by " +
  "hand and never say you cannot select: the selection shows them in the 3D view and the " +
  "Inspector.";
/** Tool rounds per instruction, so a confused model cannot loop for ever. */
const MAX_ROUNDS = 25;
/** Most characters of one tool answer the model reads, so one answer cannot fill its context. */
export const ANSWER_CHARACTERS = 40_000;
/** Most earlier exchanges a question goes with. */
export const EXCHANGES = 20;

/** A photo the person gives with a question: its file name, size in pixels and image. */
export interface Photo {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly image: Image;
}

/** An earlier question and its reply, which the next question may refer to. */
export interface Exchange {
  readonly question: string;
  readonly reply: string;
}
/** Arguments the server fills in for the command bar; the model need not give them. */
const SERVER_ARGS = ["model", "instruction"];

/**
 * Answer one instruction with `provider`, letting it use `tools`, after the earlier exchanges
 * of the conversation; each step is told to `onStep` as it is done.
 */
export async function converse(input: {
  readonly provider: ChatProvider;
  readonly tools: readonly Tool[];
  readonly instruction: string;
  /** The objectids selected in the editor, which the instruction may call the selection. */
  readonly selection: readonly string[];
  /** The draft change set open in the editor, which the instruction may continue. */
  readonly changeSet?: string;
  /** Photos given with the instruction, which the model sees with it. */
  readonly photos?: readonly Photo[];
  readonly history?: readonly Exchange[];
  readonly onStep?: (step: Step) => void;
  /** Stops the conversation when the person stops waiting. */
  readonly signal?: AbortSignal;
}): Promise<
  { ok: true; reply: string; steps: Step[] } | { ok: false; error: string; steps: Step[] }
> {
  const { provider, tools, instruction, selection, signal } = input;
  const photos = input.photos ?? [];
  const specs = tools.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: withoutServerArgs(t.inputSchema),
  }));
  const messages: Message[] = [
    ...(input.history ?? []).flatMap((e): Message[] => [
      { role: "user", text: e.question },
      { role: "assistant", text: e.reply, calls: [] },
    ]),
    {
      role: "user",
      text: withContext(instruction, selection, input.changeSet, photos),
      ...(photos.length === 0 ? {} : { images: photos.map((p) => p.image) }),
    },
  ];
  const steps: Step[] = [];
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (signal?.aborted === true) return { ok: false, error: "Stopped.", steps };
    const turn = await provider.turn({
      system: SYSTEM,
      messages,
      tools: specs,
      ...(signal === undefined ? {} : { signal }),
    });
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
      // Only a writing tool's change set is one the person reviews; drafts reads them.
      const opened =
        outcome.ok && tool?.access === "draft"
          ? (outcome.value as { changeSet?: unknown }).changeSet
          : undefined;
      const changeSet = isRecord(opened) && typeof opened.id === "string" ? opened.id : undefined;
      const found = outcome.ok ? foundIn(outcome.value) : undefined;
      const selected = outcome.ok
        ? foundIn((outcome.value as { selected?: unknown }).selected)
        : undefined;
      const checked = outcome.ok ? checkedIn(outcome.value) : undefined;
      const features = outcome.ok ? featuresNamedIn(outcome.value) : [];
      const file = outcome.ok ? fileIn(outcome.value) : undefined;
      const step: Step = {
        tool: call.name,
        ok: outcome.ok,
        ...(outcome.ok ? {} : { error: outcome.error }),
        ...(changeSet === undefined ? {} : { changeSet }),
        ...(found === undefined ? {} : { found }),
        ...(selected === undefined ? {} : { selected }),
        ...(checked === undefined ? {} : { checked }),
        ...(features.length === 0 ? {} : { features }),
        ...(file === undefined ? {} : { file }),
      };
      steps.push(step);
      input.onStep?.(step);
      results.push({
        id: call.id,
        content: outcome.ok
          ? withinBudget(JSON.stringify(forModel(outcome.value, file)))
          : outcome.error,
        isError: !outcome.ok,
      });
    }
    messages.push({ role: "tool", results });
  }
  return { ok: false, error: `The model did not finish within ${MAX_ROUNDS} tool rounds.`, steps };
}

/** The person's words, then what they have selected, the draft they have open and photos. */
export function withContext(
  instruction: string,
  selection: readonly string[],
  changeSet: string | undefined,
  photos: readonly Pick<Photo, "name" | "width" | "height">[] = [],
): string {
  const named = selection.slice(0, SELECTION_NAMED).join(", ");
  const rest = selection.length - SELECTION_NAMED;
  const count = selection.length === 1 ? "1 feature" : `${selection.length} features`;
  const selected =
    selection.length === 0
      ? "Nothing is selected in the editor."
      : `Selected in the editor: ${count}, ${named}${rest > 0 ? ` and ${rest} more` : ""}.`;
  const open =
    changeSet === undefined
      ? ""
      : ` The draft change set ${changeSet} is open in the editor: changes that continue its ` +
        "work go into it, with changeSet.";
  const given =
    photos.length === 0
      ? ""
      : ` Photos given with this request, in this order: ${photos
          .map((p) => `${p.name} (${p.width} × ${p.height} px)`)
          .join(", ")}.`;
  return `${instruction}\n\n${selected}${open}${given}`;
}

/** A tool's answer cut to what the model reads, saying so when it was cut. */
function withinBudget(content: string): string {
  if (content.length <= ANSWER_CHARACTERS) return content;
  return (
    `${content.slice(0, ANSWER_CHARACTERS)}…\n[The answer was cut at ` +
    `${ANSWER_CHARACTERS.toLocaleString("en")} of ${content.length.toLocaleString("en")} ` +
    "characters: ask for less at a time, with a smaller limit or fewer properties.]"
  );
}

/** A search's total and query as read, when `value` is what find or select answers. */
function foundIn(value: unknown): Found | undefined {
  if (!isRecord(value) || typeof value.total !== "number" || !isRecord(value.query)) {
    return undefined;
  }
  const query = value.query as FeatureQuery;
  return { total: value.total, ...(value.more === true ? { more: true } : {}), query };
}

/** What a geometry check read and found something in, as check answers it. */
function checkedIn(value: unknown): Checked | undefined {
  if (
    !isRecord(value) ||
    typeof value.checked !== "number" ||
    typeof value.withFindings !== "number" ||
    !Array.isArray(value.features)
  )
    return undefined;
  const objectids = value.features.flatMap((f: unknown) =>
    isRecord(f) && typeof f.objectid === "string" ? [f.objectid] : [],
  );
  return {
    features: value.checked,
    withFindings: value.withFindings,
    ...(objectids.length === 0 ? {} : { flagged: { objectids } }),
  };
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
