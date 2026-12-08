/**
 * Turns raw PROPERTY rows into display values using the schema registry: each data type says
 * which `val_*` column holds its value, which columns are qualifiers and what it references.
 * Pure: no database access.
 */
import type { FeatureSummary, PropertyReference, PropertyValue } from "@epsq/core";
import {
  codeDefinition,
  effectiveProperties,
  effectiveType,
  type PropertyDef,
  type Registry,
} from "@epsq/schema";

/** A PROPERTY row with its namespace alias and qualified data type name. */
export interface PropertyRow {
  readonly id: number;
  readonly parent_id: number | null;
  readonly namespace: string;
  readonly name: string;
  readonly type_name: string | null;
  readonly val_feature_id: number | null;
  readonly val_relation_type: number | null;
  readonly [column: `val_${string}`]: unknown;
}

/**
 * Interpret a feature's properties as a tree (nested properties under their parent).
 * `defaultCodeLists` (the project profile's) says which code list a top-level property's
 * codes without a code space come from.
 */
export function interpretProperties(
  registry: Registry,
  className: string,
  rows: readonly PropertyRow[],
  referenced: ReadonlyMap<number, FeatureSummary>,
  defaultCodeLists: Readonly<Record<string, string>> = {},
): PropertyValue[] {
  const byParent = Map.groupBy(rows, (row) => row.parent_id);

  const build = (row: PropertyRow, siblings: readonly PropertyDef[]): PropertyValue => {
    const type = row.type_name === null ? undefined : effectiveType(registry, row.type_name);
    const def = siblings.find((p) => p.namespace === row.namespace && p.name === row.name);
    const value =
      type?.valueColumn === undefined ? undefined : display(row[asColumn(type.valueColumn)]);
    const qualifiers = (type?.properties ?? []).flatMap((q) => {
      if (q.column === undefined || q.column === type?.valueColumn) return [];
      const qualifier = display(row[asColumn(q.column)]);
      return qualifier === undefined ? [] : [{ name: q.name, value: String(qualifier) }];
    });
    const reference =
      type?.join === undefined ? undefined : referenceOf(row, type.join, referenced);
    const description = def?.description ?? type?.description;
    // 3DCityDB keeps the code space of a code in val_codespace and links it to a codelist by
    // URL (https://docs.3dcitydb.org/1.2/3dcitydb/codelist-module/).
    const codeSpace =
      row.val_codespace ??
      (row.parent_id === null ? defaultCodeLists[`${row.namespace}:${row.name}`] : undefined);
    const definition =
      typeof codeSpace === "string" && value !== undefined
        ? codeDefinition(registry, codeSpace, String(value))
        : undefined;
    return {
      id: row.id,
      name: `${row.namespace}:${row.name}`,
      ...(row.type_name === null ? {} : { type: row.type_name }),
      ...(description === undefined ? {} : { description }),
      ...(value === undefined ? {} : { value }),
      ...(definition === undefined ? {} : { definition }),
      qualifiers,
      ...(reference === undefined ? {} : { reference }),
      children: [
        ...(type?.properties ?? []).flatMap((part) => inlinePart(registry, row, part)),
        ...(byParent.get(row.id) ?? []).map((child) => build(child, type?.properties ?? [])),
      ],
    };
  };

  const classProperties = effectiveProperties(registry, className) ?? [];
  return (byParent.get(null) ?? []).map((row) => build(row, classProperties));
}

/** A part kept in its owner's row (`PropertyDef.inline`), read from that row's columns. */
function inlinePart(registry: Registry, row: PropertyRow, part: PropertyDef): PropertyValue[] {
  const type =
    part.inline && part.type !== undefined ? effectiveType(registry, part.type) : undefined;
  const value =
    type?.valueColumn === undefined ? undefined : display(row[asColumn(type.valueColumn)]);
  if (type === undefined || value === undefined) return [];
  const qualifiers = type.properties.flatMap((q) => {
    const qualifier = q.column === undefined ? undefined : display(row[asColumn(q.column)]);
    return q.column === type.valueColumn || qualifier === undefined
      ? []
      : [{ name: q.name, value: String(qualifier) }];
  });
  return [
    {
      id: row.id,
      name: `${part.namespace}:${part.name}`,
      type: type.name,
      ...(part.description === undefined ? {} : { description: part.description }),
      value,
      qualifiers,
      children: [],
    },
  ];
}

function referenceOf(
  row: PropertyRow,
  join: { readonly table: string; readonly fromColumn: string },
  referenced: ReadonlyMap<number, FeatureSummary>,
): PropertyReference | undefined {
  const id = row[asColumn(join.fromColumn)];
  if (typeof id !== "number" && typeof id !== "string") return undefined;
  const numericId = Number(id);
  switch (join.table) {
    case "feature": {
      const feature = referenced.get(numericId);
      if (feature === undefined) return undefined;
      return {
        kind: "feature",
        relation: row.val_relation_type === 1 ? "contains" : "relates",
        feature,
      };
    }
    case "geometry_data":
      return { kind: "geometry", id: numericId };
    case "address":
      return { kind: "address", id: numericId };
    default:
      return { kind: "other", table: join.table, id: numericId };
  }
}

function display(raw: unknown): string | number | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (raw instanceof Date) return raw.toISOString();
  if (typeof raw === "number" || typeof raw === "string") return raw;
  if (typeof raw === "bigint") return Number(raw);
  return JSON.stringify(raw);
}

const asColumn = (column: string) => column as `val_${string}`;
