/**
 * Builds the registry from 3DCityDB v5 metadata rows (NAMESPACE, ADE, OBJECTCLASS, DATATYPE).
 * Format: https://docs.3dcitydb.org/1.2/3dcitydb/metadata-module/ and
 * `json-schema/schema-mapping.schema.json` in the 3DCityDB distribution.
 */
import {
  type ClassDef,
  type Codelist,
  createRegistry,
  type PropertyDef,
  type RegistryBuild,
  type TypeDef,
} from "./registry.ts";

export interface NamespaceRow {
  readonly id: number;
  readonly alias: string;
  readonly namespace: string;
}

export interface AdeRow {
  readonly id: number;
  readonly name: string;
}

export interface ObjectClassRow {
  readonly id: number;
  readonly superclass_id: number | null;
  readonly classname: string;
  readonly is_abstract: number;
  readonly is_toplevel: number;
  readonly ade_id: number | null;
  readonly namespace_id: number;
  readonly schema: unknown;
}

export interface DataTypeRow {
  readonly id: number;
  readonly supertype_id: number | null;
  readonly typename: string;
  readonly is_abstract: number;
  readonly ade_id: number | null;
  readonly namespace_id: number;
  readonly schema: unknown;
}

export interface CodelistRow {
  readonly id: number;
  readonly codelist_type: string;
  readonly url: string;
}

export interface CodelistEntryRow {
  readonly codelist_id: number;
  readonly code: string | null;
  readonly definition: string | null;
}

/** The metadata and codelist tables as read from a 3DCityDB v5 database. */
export interface CityDbMetadata {
  readonly namespaces: readonly NamespaceRow[];
  readonly ades: readonly AdeRow[];
  readonly objectClasses: readonly ObjectClassRow[];
  readonly dataTypes: readonly DataTypeRow[];
  readonly codelists: readonly CodelistRow[];
  readonly codelistEntries: readonly CodelistEntryRow[];
}

/** Parse metadata rows into a registry; every inconsistency is reported, none is skipped. */
export function fromCityDbMetadata(metadata: CityDbMetadata): RegistryBuild {
  const problems: string[] = [];
  const aliasById = new Map(metadata.namespaces.map((n) => [n.id, n.alias]));
  const aliasByUri = new Map(metadata.namespaces.map((n) => [n.namespace, n.alias]));
  const adeById = new Map(metadata.ades.map((a) => [a.id, a.name]));

  const qualified = (namespaceId: number, name: string, what: string) => {
    const alias = aliasById.get(namespaceId);
    if (alias === undefined) problems.push(`${what} ${name}: unknown namespace id ${namespaceId}`);
    return `${alias ?? "?"}:${name}`;
  };
  const classNames = new Map(
    metadata.objectClasses.map((r) => [r.id, qualified(r.namespace_id, r.classname, "Class")]),
  );
  const typeNames = new Map(
    metadata.dataTypes.map((r) => [r.id, qualified(r.namespace_id, r.typename, "Type")]),
  );
  const parser = mappingParser(aliasByUri, problems);

  const classes: ClassDef[] = metadata.objectClasses.map((row) => {
    const name = classNames.get(row.id) as string;
    const mapping = parser.object(row.schema, name);
    return withoutUndefined({
      name,
      description: parser.string(mapping.description),
      isAbstract: row.is_abstract === 1,
      isTopLevel: row.is_toplevel === 1,
      superclass: row.superclass_id === null ? undefined : classNames.get(row.superclass_id),
      ade: row.ade_id === null ? undefined : adeById.get(row.ade_id),
      properties: parser.properties(mapping.properties, name),
    });
  });

  const types: TypeDef[] = metadata.dataTypes.map((row) => {
    const name = typeNames.get(row.id) as string;
    const mapping = parser.object(row.schema, name);
    const properties = parser.properties(mapping.properties, name, true);
    const value = parser.optionalObject(mapping.value);
    const join = parser.optionalObject(mapping.join);
    const valueIndex = value?.property;
    return withoutUndefined({
      name,
      description: parser.string(mapping.description),
      isAbstract: row.is_abstract === 1,
      supertype: row.supertype_id === null ? undefined : typeNames.get(row.supertype_id),
      ade: row.ade_id === null ? undefined : adeById.get(row.ade_id),
      valueColumn: parser.string(value?.column),
      valueType: parser.string(value?.type),
      valueProperty: typeof valueIndex === "number" ? properties[valueIndex]?.name : undefined,
      join:
        join === undefined
          ? undefined
          : { table: String(join.table), fromColumn: String(join.fromColumn) },
      properties,
    });
  });

  const codelists = codelistsByUrl(metadata, problems);

  if (problems.length > 0) return { ok: false, problems };
  return createRegistry({ classes, types, codelists, namespaces: aliasByUri });
}

/**
 * One codelist per URL. 3DCityDB keys codelists by type and URL, so one URL may serve several
 * types; their entries are merged, and a code defined two different ways is a problem.
 */
function codelistsByUrl(metadata: CityDbMetadata, problems: string[]): Codelist[] {
  const urlById = new Map(metadata.codelists.map((c) => [c.id, c.url]));
  const byUrl = new Map<string, { types: string[]; entries: Map<string, string | undefined> }>();
  for (const row of metadata.codelists) {
    const codelist = byUrl.get(row.url) ?? { types: [] as string[], entries: new Map() };
    codelist.types.push(row.codelist_type);
    byUrl.set(row.url, codelist);
  }
  for (const entry of metadata.codelistEntries) {
    const url = urlById.get(entry.codelist_id);
    const codelist = url === undefined ? undefined : byUrl.get(url);
    if (url === undefined || codelist === undefined) {
      problems.push(`Codelist entry ${entry.code}: unknown codelist id ${entry.codelist_id}`);
      continue;
    }
    if (entry.code === null) continue;
    const definition = entry.definition ?? undefined;
    if (codelist.entries.has(entry.code) && codelist.entries.get(entry.code) !== definition) {
      problems.push(`Codelist ${url}: code ${entry.code} has two definitions`);
    }
    codelist.entries.set(entry.code, definition);
  }
  return [...byUrl].map(([url, c]) => ({ url, types: c.types, entries: c.entries }));
}

type Json = Record<string, unknown>;

/** JSON helpers that record problems instead of throwing, so one run reports everything. */
function mappingParser(aliasByUri: ReadonlyMap<string, string>, problems: string[]) {
  const object = (value: unknown, where: string): Json => {
    if (isObject(value)) return value;
    problems.push(`${where}: mapping is not a JSON object`);
    return {};
  };
  const optionalObject = (value: unknown): Json | undefined =>
    isObject(value) ? value : undefined;
  const string = (value: unknown): string | undefined =>
    typeof value === "string" ? value : undefined;

  /** A data type's (`ofType`) part with a type and no join is kept in its owner's row. */
  const properties = (value: unknown, owner: string, ofType = false): PropertyDef[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      problems.push(`${owner}: properties is not an array`);
      return [];
    }
    const raw = value.map((p) => object(p, `${owner} property`));
    return raw.map((p) => {
      const name = string(p.name) ?? "?";
      const uri = string(p.namespace);
      const namespace = uri === undefined ? undefined : aliasByUri.get(uri);
      if (namespace === undefined) {
        problems.push(`${owner}.${name}: unknown namespace ${uri ?? "(missing)"}`);
      }
      const inline = optionalObject(p.value);
      const relation = p.relationType;
      return withoutUndefined({
        name,
        namespace: namespace ?? "?",
        type: string(p.type) ?? string(inline?.type),
        column: string(inline?.column),
        inline:
          ofType && typeof p.type === "string" && p.join === undefined
            ? (true as const)
            : undefined,
        parent: typeof p.parent === "number" ? string(raw[p.parent]?.name) : undefined,
        target: string(p.target),
        relationType: relation === "contains" || relation === "relates" ? relation : undefined,
        description: string(p.description),
      });
    });
  };

  return { object, optionalObject, string, properties };
}

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Drop undefined fields so results satisfy `exactOptionalPropertyTypes`. */
function withoutUndefined<T extends object>(
  value: T,
): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };
}
