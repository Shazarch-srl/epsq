/**
 * What a person types while drawing: a length for the next edge ("5.2"), or the next corner's
 * coordinates in the database CRS ("390120.5 5819240.2").
 */
import type { Vec2 } from "@epsq/geometry";

export type TypedCorner =
  | { readonly kind: "length"; readonly metres: number }
  | { readonly kind: "place"; readonly at: Vec2 };

/** Room for two coordinates of a national grid, to the millimetre. */
const LONGEST = 28;

/** The text once `key` is typed; undefined when the key is no part of it. */
export function typeKey(typed: string, key: string): string | undefined {
  const apart = typed.includes(" ");
  const number = typed.slice(typed.indexOf(" ") + 1);
  const add = (text: string) => (typed + text).slice(0, LONGEST);
  if (/^[0-9]$/.test(key)) return add(key);
  if (key === "-") return number === "" ? add("-") : undefined;
  // A comma is a decimal point, or parts X from Y once X has its decimals.
  if (key === "." || (key === "," && !number.includes("."))) {
    return number.includes(".") ? typed : add(".");
  }
  if (key === "," || key === " ") {
    if (typed === "") return undefined;
    return apart || !Number.isFinite(Number(typed)) ? typed : add(" ");
  }
  return undefined;
}

/** What the text says; undefined while it is not a number, or misses its Y. */
export function readTyped(typed: string): TypedCorner | undefined {
  const parts = typed.split(" ");
  const [x, y] = parts.map(Number);
  if (x === undefined || parts.includes("") || parts.some((p) => !Number.isFinite(Number(p)))) {
    return undefined;
  }
  return y === undefined ? { kind: "length", metres: x } : { kind: "place", at: [x, y] };
}
