/**
 * The class change of a construction (ADR-0028): it ends, and a new feature with a new
 * objectid and the chosen class takes its place and its tree. A property its class declares
 * and the new class does not is not carried, and is said before.
 */
import { CONSTRUCTION_CLASS } from "@epsq/geometry";
import { classLabel, effectiveProperties, isSubclass, label, type Registry } from "@epsq/schema";
import type { Operation } from "./change-set.ts";
import { err, ok, type Result } from "./result.ts";

/** Give a current construction another class; a new feature takes its place. */
export interface ChangeClassParams {
  /** The feature that ends. */
  readonly objectid: string;
  /** Its version the change was prepared on. */
  readonly baseVersion: number;
  readonly className: string;
  /** The feature that takes its place. */
  readonly newObjectid: string;
  /** Its properties the new class does not have, which the new feature does not carry. */
  readonly dropped: readonly string[];
}

/** What a feature version holds, as a class change reads it. */
export interface ClassChangeSource {
  readonly objectid: string;
  readonly className: string;
  /** Qualified names of its own properties, other than those containing features. */
  readonly properties: readonly string[];
  /** The properties through which it contains features, with how many. */
  readonly contains: readonly { readonly property: string; readonly count: number }[];
}

/**
 * The classes a feature of `className` can take, by name: every other concrete top-level
 * construction in the registry; none when it is not one itself.
 */
export function classChoices(registry: Registry, className: string): string[] {
  const construction = (name: string) => {
    const def = registry.classes.get(name);
    return (
      def !== undefined &&
      !def.isAbstract &&
      def.isTopLevel &&
      isSubclass(registry, name, CONSTRUCTION_CLASS)
    );
  };
  if (!construction(className)) return [];
  return [...registry.classes.keys()].filter((c) => c !== className && construction(c)).sort();
}

/**
 * What the feature loses by taking `className`: the properties its class declares and that
 * one does not; or why it cannot take the class at all. Properties no class declares, such
 * as a name or generic attributes, belong to every feature and are carried.
 */
export function classChange(
  registry: Registry,
  source: ClassChangeSource,
  className: string,
): Result<{ readonly dropped: readonly string[] }, string> {
  if (!classChoices(registry, source.className).includes(className)) {
    return err(
      `A ${classLabel(source.className).toLowerCase()} cannot become a ${classLabel(className).toLowerCase()}: only a construction takes the class of another construction.`,
    );
  }
  const declared = (name: string) =>
    new Set((effectiveProperties(registry, name) ?? []).map((p) => `${p.namespace}:${p.name}`));
  const before = declared(source.className);
  const after = declared(className);
  const lost = (property: string) => before.has(property) && !after.has(property);
  const held = source.contains.filter((c) => lost(c.property));
  if (held.length > 0) {
    const what = held.map((c) => `${label(c.property).toLowerCase()} (${c.count})`).join(", ");
    return err(
      `It holds ${what}, which a ${classLabel(className).toLowerCase()} cannot hold. Its class can change once it holds none.`,
    );
  }
  return ok({ dropped: [...new Set(source.properties.filter(lost))].sort() });
}

/**
 * Why a prepared class change does not apply to `source`, the version it names: the class
 * does not fit, or it would drop other properties than those shown. Undefined when it applies.
 */
export function classChangeRefusal(
  registry: Registry,
  source: ClassChangeSource,
  params: ChangeClassParams,
): string | undefined {
  const checked = classChange(registry, source, params.className);
  if (!checked.ok) return checked.error;
  const { dropped } = checked.value;
  return dropped.join() === [...params.dropped].sort().join()
    ? undefined
    : `Taking this class now drops ${dropped.join(", ") || "nothing"}, not what was shown: prepare the change again.`;
}

/** Why parameters do not have the shape of a class change; undefined when they do. */
export function classChangeProblem(params: Record<string, unknown>): string | undefined {
  const { objectid, baseVersion, className, newObjectid, dropped } = params;
  const qualified = /^[A-Za-z][\w-]*:[A-Za-z_][\w.-]*$/;
  if (typeof objectid !== "string" || objectid === "") return "objectid is required.";
  if (typeof baseVersion !== "number" || !Number.isSafeInteger(baseVersion) || baseVersion < 1) {
    return "baseVersion must be the feature's version.";
  }
  if (typeof className !== "string" || !qualified.test(className)) {
    return "className must be qualified, such as brid:Bridge.";
  }
  if (typeof newObjectid !== "string" || newObjectid === "" || newObjectid === objectid) {
    return "newObjectid must name a new feature.";
  }
  if (
    !Array.isArray(dropped) ||
    !dropped.every((d) => typeof d === "string" && qualified.test(d))
  ) {
    return "dropped must list qualified property names.";
  }
  return undefined;
}

/**
 * The class changes a change set holds, by the objectid of the feature that ends: a later
 * change of the same feature replaces an earlier one, and `revert-class-change` drops it.
 * Operations come from a journal, so they were checked when appended.
 */
export function collectClassChanges(
  operations: readonly Pick<Operation, "name" | "params">[],
): Map<string, ChangeClassParams> {
  const changes = new Map<string, ChangeClassParams>();
  for (const { name, params } of operations) {
    if (name === "change-feature-class") {
      const change = params as unknown as ChangeClassParams;
      changes.set(change.objectid, change);
    }
    if (name === "revert-class-change") changes.delete(params.objectid as string);
  }
  return changes;
}
