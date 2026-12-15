/**
 * `select` (docs/architecture/llm-tools.md): selects in the editor the features a query finds,
 * as the person would from the Find panel. Offered to the editor's assistant only: an MCP
 * client has no editor to select in.
 */
import { MAX_OBJECTIDS } from "@epsq/core";
import { givenArgs, QUERY_HELP, QUERY_PROPERTIES, readQuery } from "../query-args.ts";
import { fail, ok, type Tool, type ToolDeps } from "../tool.ts";

/** `select`: the selection the editor makes of what a query finds. Changes nothing in the model. */
export function selectTool({ store }: ToolDeps): Tool {
  return {
    name: "select",
    title: "Select in the editor",
    description:
      `${QUERY_HELP} Selects the features the query finds in the editor, in place of the ` +
      `selection, at most ${MAX_OBJECTIDS.toLocaleString("en")}, and frames them in the 3D ` +
      "view; the Inspector then shows them. To select features a check or a search named, " +
      "give their objectids. Answers the query and how many it selects. Changes nothing in " +
      "the model.",
    inputSchema: { type: "object", properties: QUERY_PROPERTIES, additionalProperties: false },
    access: "read",
    async call(given) {
      const parsed = readQuery(givenArgs(given), store.registry);
      if (!parsed.ok) return fail(parsed.error);
      const query = parsed.value;
      const found = await store.findFeatures(query, { limit: 1, offset: 0, names: false });
      if (found.total === 0)
        return fail("The query finds no features: the selection is as it was.");
      return ok({
        selected: {
          query,
          total: found.total,
          ...(found.more === undefined ? {} : { more: true }),
        },
      });
    },
  };
}
