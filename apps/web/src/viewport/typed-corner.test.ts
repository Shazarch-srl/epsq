import { describe, expect, it } from "vitest";
import { readTyped, typeKey } from "./typed-corner.ts";

/** What pressing these keys one after the other leaves typed. */
const press = (keys: string) => [...keys].reduce((typed, key) => typeKey(typed, key) ?? typed, "");

describe("what is typed while drawing", () => {
  it("is a length, with a comma or a point for the decimals", () => {
    expect(readTyped(press("5,25"))).toEqual({ kind: "length", metres: 5.25 });
    expect(readTyped(press("5.25"))).toEqual({ kind: "length", metres: 5.25 });
  });

  it("is a corner's coordinates once a space parts X from Y", () => {
    expect(readTyped(press("390120.5 5819240.25"))).toEqual({
      kind: "place",
      at: [390120.5, 5819240.25],
    });
  });

  it("takes coordinates parted by a comma, as they are often written", () => {
    expect(press("390120.5, 5819240.25")).toBe("390120.5 5819240.25");
  });

  it("takes coordinates below zero", () => {
    expect(readTyped(press("-12.5 -3"))).toEqual({ kind: "place", at: [-12.5, -3] });
  });

  it("says nothing yet while Y is missing", () => {
    expect(readTyped(press("390120.5 "))).toBeUndefined();
    expect(readTyped("")).toBeUndefined();
  });

  it("leaves the tools' own keys alone", () => {
    expect(typeKey("5", "p")).toBeUndefined();
    expect(typeKey("", " ")).toBeUndefined();
    expect(typeKey("5", "-")).toBeUndefined();
  });
});
