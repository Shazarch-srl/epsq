/**
 * The MCP endpoint (ADR-0014, docs/architecture/llm-tools.md): JSON-RPC 2.0 over MCP's
 * Streamable HTTP transport, answered with plain JSON (no streaming, no sessions). Tools speak
 * in registry terms and domain operations; writing tools only make draft change sets, which a
 * person reviews and commits in the editor (ADR-0007).
 */

import type { Context, Hono } from "hono";
import { GUIDE } from "./guide.ts";
import { getPrompt, listPrompts } from "./prompts.ts";
import { toolsFor } from "./registry.ts";
import { listResources, listResourceTemplates, readResource } from "./resources.ts";
import { isRecord, type Tool, type ToolDeps } from "./tool.ts";

/** Protocol revisions this endpoint speaks, newest first. */
const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;

/** Mount POST /mcp on `app`. */
export function routeMcp(app: Hono, deps: ToolDeps) {
  const tools = toolsFor(deps);
  app.get("/mcp", (c) => c.json({ error: "This endpoint answers POST requests only." }, 405));
  app.post("/mcp", async (c) => {
    if (!sameOrigin(c)) return c.json({ error: "Requests from other origins are refused." }, 403);
    const message: unknown = await c.req.json().catch(() => undefined);
    if (message === undefined) return c.json(rpcError(null, -32700, "Parse error."), 400);
    const answer = await handle(message, tools, deps);
    return answer === undefined ? c.body(null, 202) : c.json(answer);
  });
}

/** One JSON-RPC message in, its response out (undefined for notifications and responses). */
export async function handle(
  message: unknown,
  tools: readonly Tool[],
  deps: Pick<ToolDeps, "version">,
): Promise<object | undefined> {
  if (!isRecord(message) || message.jsonrpc !== "2.0") {
    return rpcError(null, -32600, "Send one JSON-RPC 2.0 message.");
  }
  const { id, method } = message;
  if (id === undefined || typeof method !== "string") return undefined;
  if (typeof id !== "string" && typeof id !== "number") {
    return rpcError(null, -32600, "The id must be a string or a number.");
  }
  const params = isRecord(message.params) ? message.params : {};
  const result = (value: object) => ({ jsonrpc: "2.0", id, result: value });

  switch (method) {
    case "initialize": {
      const asked = params.protocolVersion;
      const known = PROTOCOL_VERSIONS.find((v) => v === asked);
      return result({
        protocolVersion: known ?? PROTOCOL_VERSIONS[0],
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
          prompts: { listChanged: false },
        },
        serverInfo: { name: "epsq", title: "EPSq", version: deps.version },
        instructions: GUIDE,
      });
    }
    case "ping":
      return result({});
    case "tools/list":
      return result({
        tools: tools.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { readOnlyHint: t.access === "read", destructiveHint: false },
        })),
      });
    case "tools/call": {
      const tool = tools.find((t) => t.name === params.name);
      if (tool === undefined)
        return rpcError(id, -32602, `There is no tool ${String(params.name)}.`);
      const args = isRecord(params.arguments) ? params.arguments : {};
      const outcome = await tool.call(args);
      return result(
        outcome.ok
          ? {
              content: [{ type: "text", text: JSON.stringify(outcome.value) }],
              structuredContent: outcome.value,
            }
          : { content: [{ type: "text", text: outcome.error }], isError: true },
      );
    }
    case "resources/list":
      return result({ resources: listResources(tools) });
    case "resources/templates/list":
      return result({ resourceTemplates: listResourceTemplates(tools) });
    case "resources/read": {
      const read = await readResource(String(params.uri), tools);
      // -32002 is MCP's "resource not found"; a tool's refusal says why in the same way.
      return read.ok ? result(read.value) : rpcError(id, -32002, read.error);
    }
    case "prompts/list":
      return result({ prompts: listPrompts() });
    case "prompts/get": {
      const prompt = getPrompt(params.name, params.arguments);
      return prompt.ok ? result(prompt.value) : rpcError(id, -32602, prompt.error);
    }
    default:
      return rpcError(id, -32601, `Method ${method} is not supported.`);
  }
}

/** Browsers send Origin; a page on another site must not drive the tools (DNS rebinding). */
function sameOrigin(c: Context): boolean {
  const origin = c.req.header("origin");
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === c.req.header("host");
  } catch {
    return false;
  }
}

const rpcError = (id: string | number | null, code: number, message: string) => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});
