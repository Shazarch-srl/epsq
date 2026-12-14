/**
 * `find` (docs/architecture/llm-tools.md): current features by class, text, attribute
 * conditions, measures and area, as the editor's Find panel reads them, a page at a time.
 */
import { MAX_OBJECTIDS } from "@epsq/core";
import { label } from "@epsq/schema";
import { givenArgs, QUERY_HELP, QUERY_PROPERTIES, readQuery } from "../query-args.ts";
import { fail, ok, type Tool, type ToolDeps, wholeNumber } from "../tool.ts";

/** The most features one call lists; the total is always given. */
const PAGE = 100;

/** `find`: a page of the current features a query finds, and how many it finds. Read-only. */
export function findTool(deps: ToolDeps): Tool {
  const { store } = deps;
  const { registry } = store;
  return {
    name: "find",
    title: "Find features",
    description:
      `${QUERY_HELP} Answers the query as read, the total (with more: true past ` +
      `${MAX_OBJECTIDS.toLocaleString("en")}) and a page of the features in objectid order: ` +
      `limit (at most ${PAGE}) from offset. To count or sum them up, use aggregate. Read-only.`,
    inputSchema: {
      type: "object",
      properties: {
        ...QUERY_PROPERTIES,
        limit: { type: "integer", minimum: 1, maximum: PAGE, description: `At most ${PAGE}.` },
        offset: {
          type: "integer",
          minimum: 0,
          description: "Features to skip, for the next page.",
        },
      },
      additionalProperties: false,
    },
    access: "read",
    async call(given) {
      const args = givenArgs(given);
      const parsed = readQuery(args, registry);
      if (!parsed.ok) return fail(parsed.error);
      const limit = wholeNumber(args.limit ?? PAGE, 1, PAGE);
      if (limit === undefined) return fail(`limit is a whole number from 1 to ${PAGE}.`);
      const offset = wholeNumber(args.offset ?? 0, 0, MAX_OBJECTIDS);
      if (offset === undefined) return fail("offset is a whole number, 0 or more.");
      const query = parsed.value;
      const found = await store.findFeatures(query, { limit, offset });
      return ok({
        ...(query.className === undefined
          ? {}
          : { class: query.className, label: label(query.className) }),
        // The query as read: the editor selects what it finds with the same query.
        query,
        total: found.total,
        ...(found.more === undefined ? {} : { more: true }),
        offset,
        features: found.features.map((f) => ({
          objectid: f.objectid,
          class: f.className,
          ...(f.name === undefined ? {} : { name: f.name }),
        })),
      });
    },
  };
}
