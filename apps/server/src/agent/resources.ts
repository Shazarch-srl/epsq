/**
 * MCP resources (docs/architecture/llm-tools.md): what a person can attach to a conversation
 * in their own client, read through the same tools a model calls, so a resource and a tool
 * answer never differ. Read-only.
 */
import type { Result } from "@epsq/core";
import type { Tool } from "./tool.ts";

/** A resource at a fixed address, read by calling `tool` without arguments. */
interface FixedResource {
  readonly uri: string;
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly tool: string;
}

/** Resources at an address with one part to fill in, `{part}`, given to `tool` as `argument`. */
interface TemplateResource {
  readonly uriTemplate: string;
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly tool: string;
  readonly argument: string;
}

const FIXED: readonly FixedResource[] = [
  {
    uri: "epsq://overview",
    name: "overview",
    title: "The model at a glance",
    description: "The CRS, the completeness profile and the features of each top-level class.",
    tool: "overview",
  },
  {
    uri: "epsq://drafts",
    name: "drafts",
    title: "Open drafts",
    description: "The change sets not yet committed or discarded, newest first.",
    tool: "drafts",
  },
];

const TEMPLATES: readonly TemplateResource[] = [
  {
    uriTemplate: "epsq://classes/{class}",
    name: "class",
    title: "A class",
    description: "A CityGML class: its properties, their types and what the profile requires.",
    tool: "schema",
    argument: "class",
  },
  {
    uriTemplate: "epsq://features/{objectid}",
    name: "feature",
    title: "A feature",
    description: "One feature by objectid: its properties, shape and history.",
    tool: "explain",
    argument: "objectid",
  },
];

const MIME_TYPE = "application/json";

/** The fixed resources whose tool is offered, as `resources/list` lists them. */
export function listResources(tools: readonly Tool[]): object[] {
  return FIXED.filter((r) => offers(tools, r.tool)).map(({ tool, ...r }) => ({
    ...r,
    mimeType: MIME_TYPE,
  }));
}

/** The resource templates whose tool is offered, as `resources/templates/list` lists them. */
export function listResourceTemplates(tools: readonly Tool[]): object[] {
  return TEMPLATES.filter((r) => offers(tools, r.tool)).map(({ tool, argument, ...r }) => ({
    ...r,
    mimeType: MIME_TYPE,
  }));
}

/** The resource at `uri` as `resources/read` answers it, or why it cannot be read. */
export async function readResource(
  uri: string,
  tools: readonly Tool[],
): Promise<Result<object, string>> {
  const call = toolCall(uri);
  const tool = call === undefined ? undefined : tools.find((t) => t.name === call.tool);
  if (call === undefined || tool === undefined) {
    return { ok: false, error: `There is no resource ${uri}.` };
  }
  const answer = await tool.call(call.args);
  if (!answer.ok) return answer;
  return {
    ok: true,
    value: { contents: [{ uri, mimeType: MIME_TYPE, text: JSON.stringify(answer.value) }] },
  };
}

/** The tool and arguments an address stands for. */
function toolCall(uri: string): { tool: string; args: Record<string, unknown> } | undefined {
  const fixed = FIXED.find((r) => r.uri === uri);
  if (fixed !== undefined) return { tool: fixed.tool, args: {} };
  for (const t of TEMPLATES) {
    const prefix = t.uriTemplate.slice(0, t.uriTemplate.indexOf("{"));
    const part = uri.startsWith(prefix) ? uri.slice(prefix.length) : "";
    if (part !== "" && !part.includes("/")) {
      return { tool: t.tool, args: { [t.argument]: decodeURIComponent(part) } };
    }
  }
  return undefined;
}

const offers = (tools: readonly Tool[], name: string) => tools.some((t) => t.name === name);
