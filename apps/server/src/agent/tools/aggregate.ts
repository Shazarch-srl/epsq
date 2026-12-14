/**
 * `aggregate` (docs/architecture/llm-tools.md): how many features a query finds by class or
 * by value of a property, with the sum, mean and range of a numeric property.
 */
import { parseFeatureGrouping } from "@epsq/core";
import { label } from "@epsq/schema";
import { givenArgs, QUERY_HELP, QUERY_PROPERTIES, readQuery } from "../query-args.ts";
import { fail, ok, type Tool, type ToolDeps, wholeNumber } from "../tool.ts";

/** The most groups one call answers, largest first. */
const GROUPS = 100;

/** `aggregate`: the features a query finds, counted and summed up in groups. Read-only. */
export function aggregateTool(deps: ToolDeps): Tool {
  const { store } = deps;
  const { registry } = store;
  return {
    name: "aggregate",
    title: "Count and sum up features",
    description:
      `${QUERY_HELP} Counts the features the query finds: all together, or by class (by: ` +
      '"class"), or by each value of a property (by: "bldg:function"; a feature with two ' +
      "values counts in both; the group without a key holds those without it). With of, a " +
      "numeric property (con:height/con:value), each group also gives how many have it, " +
      `their sum, mean, least and greatest value. Answers the largest groups, at most ${GROUPS} ` +
      "(limit), with more: true when there are others. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        ...QUERY_PROPERTIES,
        by: {
          type: "string",
          description: "class, or a qualified property name or property/part to group by.",
        },
        of: {
          type: "string",
          description: "A numeric property or property/part to sum up in each group.",
        },
        limit: { type: "integer", minimum: 1, maximum: GROUPS, description: `At most ${GROUPS}.` },
      },
      additionalProperties: false,
    },
    access: "read",
    async call(given) {
      const args = givenArgs(given);
      const query = readQuery(args, registry);
      if (!query.ok) return fail(query.error);
      const grouping = parseFeatureGrouping({ by: args.by, of: args.of });
      if (!grouping.ok) return fail(grouping.error);
      const limit = wholeNumber(args.limit ?? GROUPS, 1, GROUPS);
      if (limit === undefined) return fail(`limit is a whole number from 1 to ${GROUPS}.`);
      const answer = await store.aggregate(query.value, { ...grouping.value, limit });
      return ok({
        query: query.value,
        ...grouping.value,
        ...answer,
        // Class names are labelled as the editor shows them.
        groups:
          grouping.value.by === "class"
            ? answer.groups.map((g) => (g.key === undefined ? g : { ...g, label: label(g.key) }))
            : answer.groups,
      });
    },
  };
}
