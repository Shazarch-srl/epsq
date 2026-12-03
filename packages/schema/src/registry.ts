/**
 * Registry of CityGML classes as registered in 3DCityDB v5 OBJECTCLASS metadata.
 * See docs/architecture/schema-registry.md and ADR-0002.
 */

export type RelationType = "contains" | "relates";

/** A property as declared in a class's JSON mapping (`schema` column). */
export interface PropertyDef {
  readonly name: string;
  readonly namespace: string;
  /** DATATYPE identifier, e.g. a code or measure type. */
  readonly type?: string;
  /** Target class or geometry type for feature/geometry properties. */
  readonly target?: string;
  readonly relationType?: RelationType;
  readonly description?: string;
}

/** A feature class. `name` is qualified with its namespace alias, e.g. `ns:ClassName`. */
export interface ClassDef {
  readonly name: string;
  readonly isAbstract: boolean;
  readonly isTopLevel: boolean;
  readonly superclass?: string;
  /** Name of the ADE that defines this class, if any. */
  readonly ade?: string;
  /** Own properties only; inherited ones are resolved by `effectiveProperties`. */
  readonly properties: readonly PropertyDef[];
}

export interface Registry {
  readonly classes: ReadonlyMap<string, ClassDef>;
}

export type RegistryBuild =
  | { readonly ok: true; readonly registry: Registry }
  | { readonly ok: false; readonly problems: readonly string[] };

/** Build a registry, rejecting duplicate classes, unknown superclasses and inheritance cycles. */
export function createRegistry(classes: Iterable<ClassDef>): RegistryBuild {
  const byName = new Map<string, ClassDef>();
  const problems: string[] = [];

  for (const def of classes) {
    if (byName.has(def.name)) problems.push(`Duplicate class ${def.name}`);
    else byName.set(def.name, def);
  }

  for (const def of byName.values()) {
    if (def.superclass !== undefined && !byName.has(def.superclass)) {
      problems.push(`Class ${def.name} extends unknown class ${def.superclass}`);
    }
    if (hasCycle(def, byName)) problems.push(`Inheritance cycle through ${def.name}`);
  }

  return problems.length > 0
    ? { ok: false, problems }
    : { ok: true, registry: { classes: byName } };
}

/**
 * Own and inherited properties of a class, from the root class down.
 * A subclass redeclaring a property (same namespace and name) replaces the inherited one.
 * Returns `undefined` for an unknown class.
 */
export function effectiveProperties(
  registry: Registry,
  className: string,
): readonly PropertyDef[] | undefined {
  const chain = ancestry(registry, className);
  if (chain === undefined) return undefined;

  const byKey = new Map<string, PropertyDef>();
  for (const def of chain) {
    for (const property of def.properties) {
      byKey.set(`${property.namespace}:${property.name}`, property);
    }
  }
  return [...byKey.values()];
}

/** The class and its superclasses, root first. */
function ancestry(registry: Registry, className: string): ClassDef[] | undefined {
  const chain: ClassDef[] = [];
  let current = registry.classes.get(className);
  if (current === undefined) return undefined;
  while (current !== undefined) {
    chain.unshift(current);
    current =
      current.superclass === undefined ? undefined : registry.classes.get(current.superclass);
  }
  return chain;
}

function hasCycle(start: ClassDef, byName: ReadonlyMap<string, ClassDef>): boolean {
  const seen = new Set<string>([start.name]);
  let next = start.superclass;
  while (next !== undefined) {
    if (seen.has(next)) return true;
    seen.add(next);
    next = byName.get(next)?.superclass;
  }
  return false;
}
