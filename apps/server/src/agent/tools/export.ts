/**
 * `export` (docs/architecture/llm-tools.md): the features a query finds as a file a person
 * can open elsewhere, a CSV table or GeoJSON, with the attributes asked for. CityGML export,
 * with history, is citydb-tool's (ADR-0023).
 */
import { isPropertyPath } from "@epsq/core";
import type { FeatureRow } from "@epsq/db";
import { givenArgs, QUERY_HELP, QUERY_PROPERTIES, readQuery } from "../query-args.ts";
import { fail, list, ok, type Tool, type ToolDeps, text, wholeNumber } from "../tool.ts";

/** The most features and properties a file holds. */
const FEATURES = 1000;
const PROPERTIES = 20;

/** A file a tool answers with: the editor offers it to save, an MCP client gets it whole. */
export interface ToolFile {
  readonly name: string;
  readonly type: "text/csv" | "application/geo+json";
  readonly content: string;
}

/** `export`: the features a query finds, as CSV or GeoJSON. Read-only. */
export function exportTool(deps: ToolDeps): Tool {
  const { store } = deps;
  return {
    name: "export",
    title: "Export features",
    description:
      `${QUERY_HELP} Makes a file of the features the query finds, at most ` +
      `${FEATURES.toLocaleString("en")} in objectid order: format csv, a row per feature ` +
      "with its objectid, class, name and the values of properties (property or " +
      "property/part, several values joined by ;), or geojson, the same as properties of " +
      "each feature with its extent's plan in WGS 84 as geometry. The person saves the file; " +
      "give it a name. Read-only.",
    inputSchema: {
      type: "object",
      required: ["format"],
      properties: {
        ...QUERY_PROPERTIES,
        format: { enum: ["csv", "geojson"] },
        properties: {
          type: "array",
          items: { type: "string" },
          maxItems: PROPERTIES,
          description: "Qualified properties or property/part to give the values of.",
        },
        name: { type: "string", description: "The file's name, without extension." },
        limit: { type: "integer", minimum: 1, maximum: FEATURES },
      },
      additionalProperties: false,
    },
    access: "read",
    async call(given) {
      const args = givenArgs(given);
      const query = readQuery(args, store.registry);
      if (!query.ok) return fail(query.error);
      const format = args.format;
      if (format !== "csv" && format !== "geojson") return fail("format is csv or geojson.");
      const properties = list(args.properties);
      if (properties.length > PROPERTIES || !properties.every(isPropertyPath)) {
        return fail(
          `properties lists at most ${PROPERTIES} qualified names, or property/part paths.`,
        );
      }
      const limit = wholeNumber(args.limit ?? FEATURES, 1, FEATURES);
      if (limit === undefined) return fail(`limit is a whole number from 1 to ${FEATURES}.`);
      const table = await store.featureTable(query.value, {
        properties,
        extent: format === "geojson",
        limit,
      });
      const name = (text(args.name) || "features").replace(/[^\w.-]+/g, "-");
      const file: ToolFile =
        format === "csv"
          ? { name: `${name}.csv`, type: "text/csv", content: toCsv(table.rows, properties) }
          : {
              name: `${name}.geojson`,
              type: "application/geo+json",
              content: toGeoJson(table.rows),
            };
      return ok({
        query: query.value,
        features: table.rows.length,
        ...(table.more === undefined ? {} : { more: true }),
        file,
      });
    },
  };
}

/** A CSV table (RFC 4180): a header, then a row per feature. */
export function toCsv(rows: readonly FeatureRow[], properties: readonly string[]): string {
  const field = (value: string) =>
    /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  const lines = [
    ["objectid", "class", "name", ...properties],
    ...rows.map((r) => [
      r.objectid,
      r.className,
      r.name ?? "",
      ...properties.map((p) => r.values[p] ?? ""),
    ]),
  ];
  return `${lines.map((line) => line.map(field).join(",")).join("\r\n")}\r\n`;
}

/** A GeoJSON feature collection (RFC 7946); a feature without an extent has no geometry. */
export function toGeoJson(rows: readonly FeatureRow[]): string {
  return JSON.stringify({
    type: "FeatureCollection",
    features: rows.map((r) => ({
      type: "Feature",
      id: r.objectid,
      geometry: r.extent ?? null,
      properties: {
        objectid: r.objectid,
        class: r.className,
        ...(r.name === undefined ? {} : { name: r.name }),
        ...r.values,
      },
    })),
  });
}
