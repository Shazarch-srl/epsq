/**
 * `schema` (docs/architecture/llm-tools.md): classes, their properties, data types and code
 * lists as the registry has them (ADR-0002), with what the profile asks.
 */
import { classChoices, constructionParts } from "@epsq/core";
import { codelistViews, label, propertyViews, type Registry, typeViews } from "@epsq/schema";
import { type Profile, requiredOf } from "@epsq/validation";
import { fail, ok, resolveClass, type Tool, type ToolDeps, text } from "../tool.ts";

/** The most classes or types a search answers, and codes a code list lists. */
const LISTED = 50;
const CODES = 200;

/** `schema`: a class, a data type, or the classes and types a word finds. Read-only. */
export function schemaTool(deps: ToolDeps): Tool {
  const { store } = deps;
  return {
    name: "schema",
    title: "Read the schema",
    description:
      "The CityGML classes and data types of this database, with its ADEs, as its registry " +
      "has them. With class: what the class is, its superclass, the properties it may have " +
      "(each with its data type, the class that declares it, and whether the profile requires " +
      "it or binds it to a code list), the class of the parts it takes and the classes it can " +
      "change to. With type: a data type's value, qualifiers, parts and code lists with their " +
      `codes. With search: up to ${LISTED} classes and types whose name or description holds ` +
      "the words. Without arguments: the top-level classes. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        class: { type: "string", description: "A class name, qualified or local." },
        type: { type: "string", description: "A qualified data type name, e.g. con:Height." },
        search: {
          type: "string",
          description: "Words in a class's or type's name or description.",
        },
      },
      additionalProperties: false,
    },
    access: "read",
    async call(args) {
      const { registry, profile } = store;
      if (text(args.class) !== "") {
        const className = resolveClass(registry, text(args.class));
        if (className === undefined) return fail(`${text(args.class)} is not a registered class.`);
        return ok(classView(registry, profile, className));
      }
      if (text(args.type) !== "") {
        const type = typeViews(registry).find((t) => t.name === text(args.type));
        if (type === undefined) return fail(`${text(args.type)} is not a registered data type.`);
        const codeLists = codelistViews(registry)
          .filter((c) => c.types.includes(type.name))
          .map((c) => ({
            url: c.url,
            codes: c.entries.length,
            entries: c.entries.slice(0, CODES),
          }));
        return ok({ ...type, codeLists });
      }
      if (text(args.search) !== "") return ok(search(registry, text(args.search)));
      return ok({
        classes: [...registry.classes.values()]
          .filter((c) => c.isTopLevel && !c.isAbstract)
          .map((c) => ({ class: c.name, label: label(c.name), ...(c.ade ? { ade: c.ade } : {}) })),
      });
    },
  };
}

/** A class with its properties, marked with what the profile asks of them. */
function classView(registry: Registry, profile: Profile, className: string) {
  const def = registry.classes.get(className);
  const required = requiredOf(profile, registry, className);
  const part = constructionParts(registry, className)?.part;
  const becomes = classChoices(registry, className);
  return {
    class: className,
    label: label(className),
    ...(def?.description === undefined ? {} : { description: def.description }),
    ...(def?.superclass === undefined ? {} : { superclass: def.superclass }),
    abstract: def?.isAbstract === true,
    topLevel: def?.isTopLevel === true,
    ...(def?.ade === undefined ? {} : { ade: def.ade }),
    ...(part === undefined ? {} : { parts: part }),
    ...(becomes.length === 0 ? {} : { becomes }),
    properties: (propertyViews(registry, className) ?? []).map((p) => {
      const codeList = profile.codeLists[p.name];
      return {
        ...p,
        label: label(p.name),
        ...(required.has(p.name) ? { required: true } : {}),
        ...(codeList === undefined ? {} : { codeList }),
      };
    }),
  };
}

/** Classes and types whose name, label or description holds every word of `words`. */
function search(registry: Registry, words: string) {
  const wanted = words.toLowerCase().split(/\s+/);
  const holds = (...texts: (string | undefined)[]) => {
    const haystack = texts.join(" ").toLowerCase();
    return wanted.every((w) => haystack.includes(w));
  };
  const classes = [...registry.classes.values()]
    .filter((c) => holds(c.name, label(c.name), c.description))
    .map((c) => ({ class: c.name, label: label(c.name), topLevel: c.isTopLevel }));
  const types = typeViews(registry)
    .filter((t) => holds(t.name, t.description))
    .map((t) => ({ type: t.name }));
  return {
    classes: classes.slice(0, LISTED),
    types: types.slice(0, LISTED),
    ...(classes.length > LISTED || types.length > LISTED ? { more: true } : {}),
  };
}
