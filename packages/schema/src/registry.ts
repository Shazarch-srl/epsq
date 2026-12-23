/**
 * Registry of CityGML classes and data types as registered in 3DCityDB v5 metadata
 * (OBJECTCLASS, DATATYPE). See docs/architecture/schema-registry.md and ADR-0002.
 * Names are qualified with the namespace alias, e.g. `ns:Name`.
 */

export type RelationType = "contains" | "relates";

/** A property as declared in a class or type mapping (`schema` column). */
export interface PropertyDef {
  readonly name: string;
  /** Namespace alias. */
  readonly namespace: string;
  /** A DATATYPE name (`ns:Type`) or, for inline columns, a primitive (`string`, `integer`, …). */
  readonly type?: string;
  /** Column of the owning table when the value is stored inline. */
  readonly column?: string;
  /**
   * A part of a data type kept in its owner's own row, in the columns of its type: the mapping
   * gives it a type and no join (`targetResource` of `core:ExternalReference`, in `val_uri`).
   */
  readonly inline?: true;
  /** Name of the sibling property this one qualifies (e.g. the code space of an identifier). */
  readonly parent?: string;
  /** Target class for feature properties. */
  readonly target?: string;
  readonly relationType?: RelationType;
  readonly description?: string;
}

/** A feature class. */
export interface ClassDef {
  readonly name: string;
  readonly description?: string;
  readonly isAbstract: boolean;
  readonly isTopLevel: boolean;
  readonly superclass?: string;
  /** Name of the ADE that defines this class, if any. */
  readonly ade?: string;
  /** Own properties only; inherited ones are resolved by `effectiveProperties`. */
  readonly properties: readonly PropertyDef[];
}

/** A data type: how a property value is stored in the PROPERTY table. */
export interface TypeDef {
  readonly name: string;
  readonly description?: string;
  readonly isAbstract: boolean;
  readonly supertype?: string;
  readonly ade?: string;
  /** PROPERTY column holding the main value (e.g. `val_string`). */
  readonly valueColumn?: string;
  /** JSON type of that value in the mapping: `string`, `integer`, `double`, `boolean`, … */
  readonly valueType?: string;
  /** Name of the nested property that holds the main value (e.g. `value` of a height). */
  readonly valueProperty?: string;
  /** Table referenced through `fromColumn` (feature, geometry_data, address, …). */
  readonly join?: { readonly table: string; readonly fromColumn: string };
  /** Own qualifiers and nested properties; inherited ones are resolved by `effectiveType`. */
  readonly properties: readonly PropertyDef[];
}

/**
 * A codelist registered in 3DCityDB. Its URL identifies it: a code value refers to it through
 * its `codeSpace` (https://docs.3dcitydb.org/1.2/3dcitydb/codelist-module/).
 */
export interface Codelist {
  readonly url: string;
  /** CityGML data types it provides values for, e.g. `bldg:BuildingFunctionValue`. */
  readonly types: readonly string[];
  /** Code → definition. */
  readonly entries: ReadonlyMap<string, string | undefined>;
}

export interface Registry {
  readonly classes: ReadonlyMap<string, ClassDef>;
  readonly types: ReadonlyMap<string, TypeDef>;
  /** By URL. */
  readonly codelists: ReadonlyMap<string, Codelist>;
  /** Alias of each registered namespace, by its URI: `bldg` for 3DCityDB's building module. */
  readonly namespaces: ReadonlyMap<string, string>;
}

export type RegistryBuild =
  | { readonly ok: true; readonly registry: Registry }
  | { readonly ok: false; readonly problems: readonly string[] };

/** Build a registry, rejecting duplicates, unknown parents and inheritance cycles. */
export function createRegistry(input: {
  readonly classes: Iterable<ClassDef>;
  readonly types?: Iterable<TypeDef>;
  readonly codelists?: Iterable<Codelist>;
  readonly namespaces?: ReadonlyMap<string, string>;
}): RegistryBuild {
  const problems: string[] = [];
  const classes = index("class", input.classes, (c) => c.superclass, problems);
  const types = index("type", input.types ?? [], (t) => t.supertype, problems);
  const codelists = new Map<string, Codelist>();
  for (const codelist of input.codelists ?? []) {
    if (codelists.has(codelist.url)) problems.push(`Duplicate codelist ${codelist.url}`);
    else codelists.set(codelist.url, codelist);
  }
  return problems.length > 0
    ? { ok: false, problems }
    : {
        ok: true,
        registry: { classes, types, codelists, namespaces: input.namespaces ?? new Map() },
      };
}

/** True when `typeName` is `ancestor` or inherits from it. */
export function isSubtype(registry: Registry, typeName: string, ancestor: string): boolean {
  const chain = lineage(registry.types, typeName, (t) => t.supertype);
  return chain?.some((t) => t.name === ancestor) ?? false;
}

/** True when `className` is `ancestor` or inherits from it. */
export function isSubclass(registry: Registry, className: string, ancestor: string): boolean {
  const chain = lineage(registry.classes, className, (c) => c.superclass);
  return chain?.some((c) => c.name === ancestor) ?? false;
}

/** The definition of a code in the codelist its code space names, if registered. */
export function codeDefinition(
  registry: Registry,
  codeSpace: string,
  code: string,
): string | undefined {
  return registry.codelists.get(codeSpace)?.entries.get(code);
}

/**
 * Own and inherited properties of a class, from the root class down.
 * A subclass redeclaring a property (same namespace and name) replaces the inherited one.
 * `undefined` for an unknown class.
 */
export function effectiveProperties(
  registry: Registry,
  className: string,
): readonly PropertyDef[] | undefined {
  const chain = lineage(registry.classes, className, (c) => c.superclass);
  return chain === undefined ? undefined : mergeProperties(chain);
}

/** Where 3DCityDB keeps generic attributes: properties named by the data, not by a class. */
const GENERIC = "gen:";
/** The data types a generic attribute's value can have (OGC 20-010, Generics). */
const GENERIC_TYPES: ReadonlySet<string> = new Set([
  "core:String",
  "core:Integer",
  "core:Double",
  "core:Timestamp",
  "core:URI",
  "core:Measure",
  "core:Code",
]);

/** Whether a qualified property name is a generic attribute's. */
export const isGeneric = (property: string): boolean =>
  property.startsWith(GENERIC) && property.length > GENERIC.length;

/**
 * The definition of a property values of type `type` are written to on a feature of
 * `className`: one its class has, or a generic attribute, which any feature may have under any
 * name (OGC 20-010, Generics) and whose type is that of its value. Undefined when it is neither.
 */
export function propertyDef(
  registry: Registry,
  className: string,
  property: string,
  type?: string,
): PropertyDef | undefined {
  const declared = effectiveProperties(registry, className)?.find(
    (p) => `${p.namespace}:${p.name}` === property,
  );
  if (declared !== undefined || !isGeneric(property) || !registry.classes.has(className)) {
    return declared;
  }
  return {
    namespace: GENERIC.slice(0, -1),
    name: property.slice(GENERIC.length),
    type: type !== undefined && GENERIC_TYPES.has(type) ? type : "core:String",
  };
}

/**
 * The properties through which a feature of `className` contains parts of its own kind for
 * `property`: those whose class shares with it, as nearest common ancestor, the class that
 * declares the property. A Building's `bldg:buildingPart` for `bldg:roofType` (both are
 * AbstractBuildings, which declare it), but not its rooms or installations, which declare a
 * `function` of their own, nor anything for `core:name`, which every feature has.
 */
export function partProperties(
  registry: Registry,
  className: string,
  property: string,
): readonly string[] {
  const parentOf = (c: ClassDef) => c.superclass;
  const chain = lineage(registry.classes, className, parentOf) ?? [];
  const declares = (c: ClassDef) =>
    c.properties.some((p) => `${p.namespace}:${p.name}` === property);
  return mergeProperties(chain)
    .filter((p) => {
      if (p.relationType !== "contains" || p.target === undefined) return false;
      const target = lineage(registry.classes, p.target, parentOf) ?? [];
      const nearest = chain.findLast((c) => target.includes(c));
      return nearest !== undefined && declares(nearest);
    })
    .map((p) => `${p.namespace}:${p.name}`);
}

/**
 * How a construction contains parts of its own kind: the class `whole`, the class of its
 * parts and the property that holds them, as `bldg:Building`, `bldg:BuildingPart` and
 * `bldg:buildingPart` (OGC 20-010 §§8.16.1.2, 8.17.1.3, 8.18.1.3). The part's class shares
 * the whole's direct superclass, as BuildingPart shares AbstractBuilding, which sets it apart
 * from rooms, installations and surfaces. Both are concrete classes. Undefined for a class
 * without parts of its own kind, such as `con:OtherConstruction` or a part itself.
 */
export function partRelation(
  registry: Registry,
  whole: string,
): { readonly whole: string; readonly part: string; readonly property: string } | undefined {
  const def = registry.classes.get(whole);
  if (def === undefined || def.isAbstract || def.superclass === undefined) return undefined;
  const concrete = (name: string) => registry.classes.get(name)?.isAbstract === false;
  const contained = (effectiveProperties(registry, whole) ?? []).find(
    (p) =>
      p.relationType === "contains" &&
      p.target !== undefined &&
      p.target !== whole &&
      concrete(p.target) &&
      registry.classes.get(p.target)?.superclass === def.superclass,
  );
  return contained?.target === undefined
    ? undefined
    : { whole, part: contained.target, property: `${contained.namespace}:${contained.name}` };
}

/** A data type with everything inherited from its supertypes resolved. */
export function effectiveType(registry: Registry, typeName: string): TypeDef | undefined {
  const chain = lineage(registry.types, typeName, (t) => t.supertype);
  if (chain === undefined) return undefined;
  const nearestFirst = [...chain].reverse();
  const own = nearestFirst[0] as TypeDef;
  const withValue = nearestFirst.find((t) => t.valueColumn !== undefined);
  const valueColumn = withValue?.valueColumn;
  const valueType = withValue?.valueType;
  const valueProperty = nearestFirst.find((t) => t.valueProperty !== undefined)?.valueProperty;
  const join = nearestFirst.find((t) => t.join !== undefined)?.join;
  return {
    ...own,
    ...(valueColumn === undefined ? {} : { valueColumn }),
    ...(valueType === undefined ? {} : { valueType }),
    ...(valueProperty === undefined ? {} : { valueProperty }),
    ...(join === undefined ? {} : { join }),
    properties: mergeProperties(chain),
  };
}

function mergeProperties(chain: readonly { properties: readonly PropertyDef[] }[]) {
  const byKey = new Map<string, PropertyDef>();
  for (const def of chain) {
    for (const property of def.properties) {
      byKey.set(`${property.namespace}:${property.name}`, property);
    }
  }
  return [...byKey.values()];
}

function index<T extends { readonly name: string }>(
  kind: string,
  items: Iterable<T>,
  parentOf: (item: T) => string | undefined,
  problems: string[],
): Map<string, T> {
  const byName = new Map<string, T>();
  for (const item of items) {
    if (byName.has(item.name)) problems.push(`Duplicate ${kind} ${item.name}`);
    else byName.set(item.name, item);
  }
  for (const item of byName.values()) {
    const parent = parentOf(item);
    if (parent !== undefined && !byName.has(parent)) {
      problems.push(`${capitalize(kind)} ${item.name} extends unknown ${kind} ${parent}`);
    }
    if (hasCycle(item, byName, parentOf)) problems.push(`Inheritance cycle through ${item.name}`);
  }
  return byName;
}

/** The item and its ancestors, root first. */
function lineage<T>(
  byName: ReadonlyMap<string, T>,
  name: string,
  parentOf: (item: T) => string | undefined,
): T[] | undefined {
  const chain: T[] = [];
  let current = byName.get(name);
  if (current === undefined) return undefined;
  while (current !== undefined) {
    chain.unshift(current);
    const parent: string | undefined = parentOf(current);
    current = parent === undefined ? undefined : byName.get(parent);
  }
  return chain;
}

function hasCycle<T extends { readonly name: string }>(
  start: T,
  byName: ReadonlyMap<string, T>,
  parentOf: (item: T) => string | undefined,
): boolean {
  const seen = new Set<string>([start.name]);
  let next = parentOf(start);
  while (next !== undefined) {
    if (seen.has(next)) return true;
    seen.add(next);
    const item = byName.get(next);
    next = item === undefined ? undefined : parentOf(item);
  }
  return false;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
