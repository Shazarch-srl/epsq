/**
 * Summing up the current features a query finds: how many there are by class or by value of
 * a property, and the figures of a numeric property (ADR-0036, the agent's `aggregate`).
 */
import type { FeatureGrouping, FeatureQuery } from "@epsq/core";
import type { Registry } from "@epsq/schema";
import { CLASS_NAME, NUMBER, TEXT } from "./features.ts";
import { matchingSql, propertyRows } from "./find-features.ts";
import type { Queryable } from "./queryable.ts";

/** The figures of a numeric property over the features of a group that have it. */
export interface Figures {
  readonly counted: number;
  readonly sum: number;
  readonly mean: number;
  readonly min: number;
  readonly max: number;
}

/** One group: what its features share, how many they are and, with `of`, their figures. */
export interface FeatureGroup {
  /** The class or the property value; absent for the features without it, or for all. */
  readonly key?: string;
  readonly features: number;
  /** With `of`, when at least one feature of the group has it as a number. */
  readonly figures?: Figures;
}

/** How many features the query finds, and the largest groups; `more` when there are others. */
export interface FeatureGroups {
  readonly features: number;
  readonly groups: readonly FeatureGroup[];
  readonly more?: true;
}

interface GroupRow {
  key: string | null;
  features: number;
  counted: number;
  sum: number | null;
  mean: number | null;
  min: number | null;
  max: number | null;
}

/** The features `query` finds, grouped as `options` says: the `limit` largest groups. */
export async function aggregateFeatures(
  db: Queryable,
  registry: Registry,
  query: FeatureQuery,
  options: FeatureGrouping & { readonly limit: number },
): Promise<FeatureGroups> {
  const params: unknown[] = [];
  const param = (value: unknown) => `$${params.push(value)}`;
  const matching = await matchingSql(db, registry, query, param);
  const ofMatching = params.length;
  const group = groupSql(options.by, param);
  const figure = figureSql(options.of, param);
  const [{ rows }, { rows: total }] = await Promise.all([
    db.query<GroupRow>(
      `with found as (select f.id, ${CLASS_NAME} as class_name ${matching})
       select ${group.key} as key, count(distinct found.id)::int as features,
              count(${figure.value})::int as counted, sum(${figure.value}) as sum,
              avg(${figure.value}) as mean, min(${figure.value}) as min,
              max(${figure.value}) as max
         from found ${group.join} ${figure.join}
        group by 1 order by 2 desc, 1 limit ${options.limit + 1}`,
      params,
    ),
    db.query<{ features: number }>(
      `select count(*)::int as features ${matching}`,
      params.slice(0, ofMatching),
    ),
  ]);
  return {
    features: total[0]?.features ?? 0,
    groups: rows.slice(0, options.limit).map(toGroup),
    ...(rows.length > options.limit ? { more: true as const } : {}),
  };
}

/** SQL of a found feature's group key, and the join that reads it. */
function groupSql(
  by: FeatureGrouping["by"],
  param: (value: unknown) => string,
): { readonly key: string; readonly join: string } {
  if (by === undefined) return { key: "null::text", join: "" };
  if (by === "class") return { key: "found.class_name", join: "" };
  // Each value is a group of its own, so a feature with two values counts in both.
  const { rows, v } = propertyRows(by.property, "found.id", param);
  return {
    key: "g.key",
    join: `left join lateral (select distinct ${TEXT(v)} as key ${rows}) g on true`,
  };
}

/** SQL of a found feature's number to sum up (its first numeric value), and its join. */
function figureSql(
  of: string | undefined,
  param: (value: unknown) => string,
): { readonly value: string; readonly join: string } {
  if (of === undefined) return { value: "null::float8", join: "" };
  const { rows, v } = propertyRows(of, "found.id", param);
  return {
    value: "x.value",
    join: `left join lateral (select ${NUMBER(v)} as value ${rows} and ${NUMBER(v)} is not null
                               order by p.id limit 1) x on true`,
  };
}

function toGroup(row: GroupRow): FeatureGroup {
  const { sum, mean, min, max } = row;
  return {
    ...(row.key === null ? {} : { key: row.key }),
    features: row.features,
    ...(sum === null || mean === null || min === null || max === null
      ? {}
      : { figures: { counted: row.counted, sum, mean, min, max } }),
  };
}
