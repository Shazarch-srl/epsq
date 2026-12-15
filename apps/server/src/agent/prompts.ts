/**
 * MCP prompts (docs/architecture/llm-tools.md): the jobs people most often give a model, as
 * starting messages their own client offers, filled in with what they name. Each says which
 * tools to use and keeps to the rules: values only where the source states them, drafts only.
 */
import type { Result } from "@epsq/core";

interface PromptArgument {
  readonly name: string;
  readonly description: string;
  readonly required: boolean;
}

interface Prompt {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly arguments: readonly PromptArgument[];
  /** The message, from the arguments given (required ones are always there). */
  readonly text: (args: Readonly<Record<string, string>>) => string;
}

const PROMPTS: readonly Prompt[] = [
  {
    name: "report",
    title: "Report on the model",
    description: "What the model holds, how complete it is and what its geometry rules find.",
    arguments: [],
    text: () =>
      "Report on the city model: with overview, its classes and how many features each has; " +
      "with aggregate, the most common values of the main attributes of the largest classes; " +
      "with check, what the completeness profile finds missing and what the geometry rules " +
      "find. Keep it short, with numbers, and end with the three things most worth fixing.",
  },
  {
    name: "fill-from-source",
    title: "Fill in values from a source",
    description: "Draft the values a source states for the features that lack them.",
    arguments: [
      {
        name: "source",
        description: "The document, dataset or survey the values come from, and where it is.",
        required: true,
      },
      { name: "class", description: "The class to fill in, e.g. Building.", required: false },
      { name: "property", description: "The property to fill in.", required: false },
    ],
    text: (args) =>
      `Using ${args.source}, fill in ${args.property ?? "the missing values"} of the ` +
      `${args.class ?? "features"} that lack ${args.property === undefined ? "them" : "it"}. ` +
      "Find them with check or find, then propose one draft with the values the source " +
      "states, each with evidence saying where it states it. Leave out every feature the " +
      "source says nothing about. Then tell me what you drafted and what you left out, and " +
      "that I review and commit the draft in EPSq.",
  },
  {
    name: "review-draft",
    title: "Review a draft",
    description: "Go through a draft change set step by step before a person commits it.",
    arguments: [
      {
        name: "changeSet",
        description: "The draft change set's id, as drafts lists it.",
        required: true,
      },
    ],
    text: (args) =>
      `Review the draft change set ${args.changeSet} without changing it: read it with ` +
      "drafts, say in plain words what each step does, run check on the features it " +
      "changes, and tell me what to look at before I commit it in EPSq.",
  },
];

/** The prompts, as `prompts/list` lists them. */
export function listPrompts(): object[] {
  return PROMPTS.map(({ text, ...p }) => p);
}

/** The prompt `name` filled in with `args`, as `prompts/get` answers it, or what is wrong. */
export function getPrompt(name: unknown, args: unknown): Result<object, string> {
  const prompt = PROMPTS.find((p) => p.name === name);
  if (prompt === undefined) return { ok: false, error: `There is no prompt ${String(name)}.` };
  const given: Record<string, string> = {};
  for (const a of prompt.arguments) {
    const value = typeof args === "object" && args !== null ? Reflect.get(args, a.name) : undefined;
    if (typeof value === "string" && value.trim() !== "") given[a.name] = value.trim();
    else if (a.required) return { ok: false, error: `The prompt ${name} needs ${a.name}.` };
  }
  return {
    ok: true,
    value: {
      description: prompt.description,
      messages: [{ role: "user", content: { type: "text", text: prompt.text(given) } }],
    },
  };
}
