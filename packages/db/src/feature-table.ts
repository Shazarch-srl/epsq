/**
 * The current features a query finds as a table: one row per feature with the values of the
 * properties asked for and, when asked, its extent in WGS 84 (ADR-0036, the agent's `export`).
 */
import type { FeatureQuery } from "@epsq/core";
import type { Registry } from "@epsq/schema";
import { CLASS_NAME, DISPLAY_NAME, TEXT } from "./features.ts";
import { matchingSql, propertyRows } from "./find-features.ts";
import type { Queryable } from "./queryable.ts";

/** One feature: its identity, each property's values joined by "; ", and its extent. */
export interface FeatureRow {
  readonly objectid: string;
  readonly className: string;
  readonly name?: string;
  /** By property path, absent when the feature has none. */
  readonly values: Readonly<Record<string, string>>;
  /** The envelope's plan as a GeoJSON polygon in WGS 84 (RFC 7946). */
  readonly extent?: unknown;
}

/** The first `limit` features in objectid order, and `more` when the query finds others. */
export async function featureTable(
  db: Queryable,
  registry: Registry,
  query: FeatureQuery,
  options: {
    readonly properties: readonly string[];
    readonly extent: boolean;
    readonly limit: number;
  },
): Promise<{ readonly rows: readonly FeatureRow[]; readonly more?: true }> {
  const params: unknown[] = [];
  const param = (value: unknown) => `$${params.push(value)}`;
  const matching = await matchingSql(db, registry, query, param);
  const columns = options.properties.map((path, i) => {
    const { rows, v } = propertyRows(path, "f.id", param);
    return `(select string_agg(distinct ${TEXT(v)}, '; ') ${rows}) as v${i}`;
  });
  // The envelope is a 3D box; its plan, in WGS 84 as GeoJSON wants (RFC 7946 §4).
  const extent = options.extent
    ? "st_asgeojson(st_transform(st_force2d(f.envelope), 4326), 7)::json"
    : "null";
  const { rows } = await db.query<Record<string, unknown>>(
    `select f.objectid, ${CLASS_NAME} as class_name, ${DISPLAY_NAME} as name,
            ${extent} as extent ${columns.map((c) => `, ${c}`).join("")}
       ${matching} order by f.objectid limit ${options.limit + 1}`,
    params,
  );
  return {
    rows: rows.slice(0, options.limit).map((row) => toRow(row, options.properties)),
    ...(rows.length > options.limit ? { more: true as const } : {}),
  };
}

function toRow(row: Record<string, unknown>, properties: readonly string[]): FeatureRow {
  const values = Object.fromEntries(
    properties.flatMap((path, i) => {
      const value = row[`v${i}`];
      return typeof value === "string" ? [[path, value]] : [];
    }),
  );
  return {
    objectid: String(row.objectid),
    className: String(row.class_name),
    ...(typeof row.name === "string" ? { name: row.name } : {}),
    values,
    ...(row.extent === null ? {} : { extent: row.extent }),
  };
}
