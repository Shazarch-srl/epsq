/**
 * The agent's tools (ADR-0036), in the order clients list them: the same for MCP clients and
 * the editor's assistant. Read tools are always offered; draft tools only when a person is
 * identified and the database may be written.
 */
import type { Tool, ToolDeps } from "./tool.ts";
import { aggregateTool } from "./tools/aggregate.ts";
import { checkTool } from "./tools/check.ts";
import { explainTool } from "./tools/explain.ts";
import { findTool } from "./tools/find.ts";
import { mapImportTool } from "./tools/import.ts";
import { overviewTool } from "./tools/overview.ts";
import { proposeTool } from "./tools/propose.ts";
import { schemaTool } from "./tools/schema.ts";
import { sqlTool } from "./tools/sql.ts";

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
    sqlTool(deps),
  ];
  if (editing === undefined || deps.writable === false) return read;
  return [...read, proposeTool(deps, editing), mapImportTool(deps, editing)];
}
