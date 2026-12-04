/**
 * The registry as the editor needs it to build forms: plain JSON, inherited definitions
 * resolved. Served by the API; nothing here knows any CityGML class (ADR-0002).
 */
import { editableAs } from "./property-input.ts";
import { effectiveProperties, effectiveType, type Registry } from "./registry.ts";

/** A property of a class, and whether and how a person can enter its values. */
export interface PropertyView {
  /** Qualified name, e.g. `bldg:function`. */
  readonly name: string;
  readonly type?: string;
  readonly description?: string;
  readonly editable?: "value" | "parts";
  /** The class that declares it: the class itself, or the ancestor it inherits it from. */
  readonly declaredBy?: string;
}

/** A data type: its own value, its qualifiers and its parts. */
export interface TypeView {
  readonly name: string;
  readonly description?: string;
  readonly isAbstract: boolean;
  /** JSON type of its own value (`string`, `double`, …), if it has one. */
  readonly valueType?: string;
  /** Qualified name of the part holding the main value, e.g. `con:value`. */
  readonly mainPart?: string;
  readonly qualifiers: readonly {
    readonly name: string;
    readonly valueType: string;
    /** Holds a code space, which names a codelist when one is registered with that URL. */
    readonly namesCodelist?: true;
  }[];
  readonly parts: readonly PropertyView[];
}

export interface CodelistView {
  readonly url: string;
  readonly types: readonly string[];
  readonly entries: readonly { readonly code: string; readonly definition?: string }[];
}

/** Effective properties of a class, or undefined for an unknown class. */
export function propertyViews(registry: Registry, className: string): PropertyView[] | undefined {
  return effectiveProperties(registry, className)?.map((def) => {
    const editable = editableAs(registry, def);
    const name = `${def.namespace}:${def.name}`;
    const declaredBy = declaringClass(registry, className, name);
    return {
      name,
      ...(def.type === undefined ? {} : { type: def.type }),
      ...(def.description === undefined ? {} : { description: def.description }),
      ...(editable === undefined ? {} : { editable }),
      ...(declaredBy === undefined ? {} : { declaredBy }),
    };
  });
}

/** The nearest class, from `className` up, whose own properties include `property`. */
function declaringClass(registry: Registry, className: string, property: string) {
  for (let c = registry.classes.get(className); c !== undefined; ) {
    if (c.properties.some((p) => `${p.namespace}:${p.name}` === property)) return c.name;
    c = c.superclass === undefined ? undefined : registry.classes.get(c.superclass);
  }
  return undefined;
}

/** Every data type with inherited definitions resolved. */
export function typeViews(registry: Registry): TypeView[] {
  return [...registry.types.keys()].flatMap((name) => {
    const type = effectiveType(registry, name);
    if (type === undefined) return [];
    const main = type.properties.find((p) => p.name === type.valueProperty);
    return [
      {
        name,
        ...(type.description === undefined ? {} : { description: type.description }),
        isAbstract: type.isAbstract,
        ...(type.valueColumn === undefined || type.valueType === undefined
          ? {}
          : { valueType: type.valueType }),
        ...(main === undefined ? {} : { mainPart: `${main.namespace}:${main.name}` }),
        qualifiers: type.properties.flatMap((p) =>
          p.column === undefined || p.column === type.valueColumn
            ? []
            : [
                {
                  name: p.name,
                  valueType: p.type ?? "string",
                  // 3DCityDB links codelists to values through val_codespace (codelist module).
                  ...(p.column === "val_codespace" ? { namesCodelist: true as const } : {}),
                },
              ],
        ),
        parts: type.properties.flatMap((def) => {
          if (def.type === undefined || def.column !== undefined) return [];
          const editable = editableAs(registry, def);
          return [
            {
              name: `${def.namespace}:${def.name}`,
              type: def.type,
              ...(def.description === undefined ? {} : { description: def.description }),
              ...(editable === undefined ? {} : { editable }),
            },
          ];
        }),
      },
    ];
  });
}

/** Every registered codelist with its entries. */
export function codelistViews(registry: Registry): CodelistView[] {
  return [...registry.codelists.values()].map((c) => ({
    url: c.url,
    types: c.types,
    entries: [...c.entries].map(([code, definition]) =>
      definition === undefined ? { code } : { code, definition },
    ),
  }));
}
