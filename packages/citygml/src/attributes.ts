/**
 * Attribute values of a CityGML file as the property inputs EPSq writes, by the registry alone:
 * each data type says which parts, code spaces and units it has (ADR-0002).
 */
import type { NamedPropertyInput, PropertyInput } from "@epsq/core";
import {
  effectiveType,
  isSubtype,
  label,
  type PropertyDef,
  type Registry,
  type TypeDef,
  toPropertyRows,
} from "@epsq/schema";
import { href, localHref, type XmlElement } from "./xml.ts";

/** A value, or why it cannot be kept. */
export type ValueRead =
  | { readonly ok: true; readonly value: PropertyInput }
  | { readonly ok: false; readonly why: string };

/** Thrown inside this module only: a value is kept whole or not at all. */
class Unreadable extends Error {}

/** An element's name as the registry qualifies it, e.g. `con:value`. */
export type Qualify = (element: XmlElement) => string;

/** The value an element holds for the property `def`. */
export function readValue(
  registry: Registry,
  qualify: Qualify,
  def: PropertyDef,
  element: XmlElement,
): ValueRead {
  try {
    const value = inputOf(registry, qualify, def.type ?? "", element);
    // The check every edit passes: what it accepts here, the commit writes.
    const [problem] = toPropertyRows(registry, def, value).problems;
    return problem === undefined
      ? { ok: true, value }
      : { ok: false, why: `its value does not fit: ${problem.message.replace(/\.$/, "")}` };
  } catch (error) {
    if (error instanceof Unreadable) return { ok: false, why: error.message };
    throw error;
  }
}

function inputOf(
  registry: Registry,
  qualify: Qualify,
  declared: string,
  element: XmlElement,
): PropertyInput {
  // A complex value is an object of its own in the property: <con:height><con:Height>….
  const [first, second] = element.children;
  const object =
    first !== undefined && second === undefined && isSubtype(registry, qualify(first), declared)
      ? first
      : undefined;
  const typeName = object === undefined ? declared : qualify(object);
  const type = effectiveType(registry, typeName);
  if (type === undefined) throw new Unreadable("EPSq does not know its data type");
  const holder = object ?? element;
  // A reference inside a value, as a group's member in its role, is written by its objectid.
  if (type.join?.table === "feature") {
    const objectid = localHref(holder);
    if (objectid === undefined) throw new Unreadable("it links to no feature of the file");
    return { type: typeName, value: objectid };
  }
  const qualifiers = qualifiersOf(type, holder);
  if (type.valueColumn !== undefined) {
    if (holder.children.length > 0) throw new Unreadable("EPSq does not write values like it yet");
    const value = scalar(type.valueType, holder.text === "" ? href(holder) : holder.text);
    return {
      type: typeName,
      value,
      ...(qualifiers.size === 0 ? {} : { qualifiers: asRecord(qualifiers) }),
    };
  }
  const children: NamedPropertyInput[] = [];
  for (const child of holder.children) {
    const name = qualify(child);
    const part = type.properties.find((p) => `${p.namespace}:${p.name}` === name);
    if (part === undefined)
      throw new Unreadable(
        `it has a ${label(name).toLowerCase()}, which the database does not hold`,
      );
    // A part without a data type is a column of the value's own row: an information system.
    if (part.column !== undefined) qualifiers.set(part.name, child.text);
    else children.push({ name, ...inputOf(registry, qualify, part.type ?? "", child) });
  }
  return {
    type: typeName,
    children,
    ...(qualifiers.size === 0 ? {} : { qualifiers: asRecord(qualifiers) }),
  };
}

/** The XML attributes a data type keeps: a unit of measure, a code space. */
function qualifiersOf(type: TypeDef, element: XmlElement): Map<string, string> {
  const kept = new Map<string, string>();
  for (const [name, value] of element.attributes) {
    if (name.startsWith("{")) continue;
    if (!type.properties.some((p) => p.name === name && p.column !== undefined)) {
      throw new Unreadable(`it carries “${name}”, which the database does not hold`);
    }
    kept.set(name, value);
  }
  return kept;
}

const asRecord = (map: ReadonlyMap<string, string>) => Object.fromEntries(map);

/** The text as the JSON type 3DCityDB stores; a text that is no such value stays text. */
function scalar(valueType: string | undefined, text: string | undefined) {
  if (text === undefined || text === "") throw new Unreadable("it has no value");
  if (valueType === "integer" || valueType === "double") {
    const number = Number(text);
    return Number.isFinite(number) ? number : text;
  }
  if (valueType === "boolean") {
    return /^(true|1)$/.test(text) ? true : /^(false|0)$/.test(text) ? false : text;
  }
  return text;
}
