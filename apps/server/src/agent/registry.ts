/**
 * The agent's tools (ADR-0036), in the order clients list them: the same for MCP clients and
 * the editor's assistant. Read tools are always offered, `drafts` where there is a ledger;
 * draft tools only where the database may be written.
 */
import type { Tool, ToolDeps } from "./tool.ts";
import { aggregateTool } from "./tools/aggregate.ts";
import { checkTool } from "./tools/check.ts";
import { draftsTool } from "./tools/drafts.ts";
import { explainTool } from "./tools/explain.ts";
import { exportTool } from "./tools/export.ts";
import { findTool } from "./tools/find.ts";
import { mapImportTool } from "./tools/import.ts";
import { overviewTool } from "./tools/overview.ts";
import { proposeTool } from "./tools/propose.ts";
import { schemaTool } from "./tools/schema.ts";
import { selectTool } from "./tools/select.ts";
import { sqlTool } from "./tools/sql.ts";
import { undoTool } from "./tools/undo.ts";

/** The tools `deps` allows. */
export function toolsFor(deps: ToolDeps): Tool[] {
  const { editing } = deps;
  const read = [
    overviewTool(deps),
    schemaTool(deps),
    findTool(deps),
    explainTool(deps),
    aggregateTool(deps),
    checkTool(deps),
    exportTool(deps),
    sqlTool(deps),
  ];
  if (editing === undefined) return read;
  const ledger = [...read, draftsTool(deps, editing)];
  if (deps.writable === false) return ledger;
  return [
    ...ledger,
    proposeTool(deps, editing),
    undoTool(deps, editing),
    mapImportTool(deps, editing),
  ];
}

/**
 * The tools of the editor's assistant: those `deps` allows, less the import, which reads a
 * file on the person's computer, and with `select`, which selects in the editor.
 */
export function assistantTools(deps: ToolDeps): Tool[] {
  const tools = toolsFor(deps).filter((t) => t.name !== "map_import");
  const at = tools.findIndex((t) => t.name === "find") + 1;
  return [...tools.slice(0, at), selectTool(deps), ...tools.slice(at)];
}
