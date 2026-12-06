import { describe, expect, it } from "vitest";
import {
  collectCreations,
  collectEdits,
  collectReshapes,
  MAX_OBJECTIDS,
  parseOperation,
} from "./operations.ts";

const code = (value: string) => ({ type: "core:Code", value });

describe("parseOperation", () => {
  it("accepts a well-formed set-property", () => {
    const params = { objectids: ["a", "b"], property: "bldg:function", values: [code("1000")] };
    expect(parseOperation("set-property", params)).toEqual({
      ok: true,
      value: { name: "set-property", params },
    });
  });

  it("accepts nested values and an empty list (removal)", () => {
    const height = {
      type: "con:Height",
      children: [{ name: "con:value", type: "core:Measure", value: 8.5, qualifiers: { uom: "m" } }],
    };
    expect(
      parseOperation("set-property", { objectids: ["a"], property: "con:height", values: [height] })
        .ok,
    ).toBe(true);
    expect(
      parseOperation("set-property", { objectids: ["a"], property: "con:height", values: [] }).ok,
    ).toBe(true);
  });

  it("accepts a revert without values", () => {
    expect(
      parseOperation("revert-property", { objectids: ["a"], property: "bldg:function" }),
    ).toEqual({
      ok: true,
      value: { name: "revert-property", params: { objectids: ["a"], property: "bldg:function" } },
    });
  });

  it("rejects unknown operations", () => {
    expect(parseOperation("drop-table", {})).toEqual({
      ok: false,
      error: { code: "unknown-operation", name: "drop-table" },
    });
  });

  it.each([
    ["no object ids", { objectids: [], property: "bldg:function", values: [] }],
    ["repeated object ids", { objectids: ["a", "a"], property: "bldg:function", values: [] }],
    [
      "too many object ids",
      {
        objectids: Array.from({ length: MAX_OBJECTIDS + 1 }, (_, i) => `f${i}`),
        property: "bldg:function",
        values: [],
      },
    ],
    ["an unqualified property", { objectids: ["a"], property: "function", values: [] }],
    [
      "a value without a type",
      { objectids: ["a"], property: "bldg:function", values: [{ value: "x" }] },
    ],
    [
      "an object as value",
      { objectids: ["a"], property: "bldg:function", values: [{ type: "core:Code", value: {} }] },
    ],
    [
      "a nested value without a name",
      {
        objectids: ["a"],
        property: "con:height",
        values: [{ type: "con:Height", children: [{ type: "core:Measure", value: 1 }] }],
      },
    ],
  ])("rejects %s", (_, params) => {
    expect(parseOperation("set-property", params)).toMatchObject({
      ok: false,
      error: { code: "invalid-params" },
    });
  });
});

describe("collectReshapes", () => {
  const tree = (objectid: string, className: string) => ({
    objectid,
    className,
    geometries: [],
    children: [],
  });

  it("keeps the last reshape per feature, drops a reverted one, and leaves edits alone", () => {
    const journal = [
      { name: "reshape-feature", params: { feature: tree("p", "bldg:BuildingPart") } },
      { name: "reshape-feature", params: { feature: tree("p", "bldg:Building") } },
      { name: "reshape-feature", params: { feature: tree("q", "bldg:Building") } },
      { name: "revert-reshape", params: { objectid: "q" } },
    ];
    expect([...collectReshapes(journal)]).toEqual([["p", tree("p", "bldg:Building")]]);
    expect(collectEdits(journal).size).toBe(0);
    expect(collectCreations(journal).size).toBe(0);
  });

  it("refuses a reshape that is not a well-formed tree", () => {
    expect(parseOperation("reshape-feature", { feature: { objectid: "p" } }).ok).toBe(false);
    expect(parseOperation("revert-reshape", {}).ok).toBe(false);
  });
});

describe("collectEdits", () => {
  it("keeps the last value per feature and property", () => {
    const edits = collectEdits([
      {
        name: "set-property",
        params: { objectids: ["a", "b"], property: "bldg:function", values: [code("1000")] },
      },
      {
        name: "set-property",
        params: { objectids: ["b"], property: "bldg:function", values: [code("2000")] },
      },
      { name: "set-property", params: { objectids: ["b"], property: "bldg:class", values: [] } },
    ]);
    expect(edits.get("a")?.get("bldg:function")).toEqual([code("1000")]);
    expect(edits.get("b")?.get("bldg:function")).toEqual([code("2000")]);
    expect(edits.get("b")?.get("bldg:class")).toEqual([]);
  });

  it("drops reverted properties, and features with nothing left to change", () => {
    const edits = collectEdits([
      {
        name: "set-property",
        params: { objectids: ["a", "b"], property: "bldg:function", values: [code("1000")] },
      },
      {
        name: "set-property",
        params: { objectids: ["a"], property: "bldg:class", values: [code("1")] },
      },
      { name: "revert-property", params: { objectids: ["a", "b"], property: "bldg:function" } },
    ]);
    expect([...edits.keys()]).toEqual(["a"]);
    expect([...(edits.get("a")?.keys() ?? [])]).toEqual(["bldg:class"]);
  });

  it("refuses a journal entry that is not a valid operation", () => {
    expect(() => collectEdits([{ name: "set-property", params: {} }])).toThrow(/invalid operation/);
  });
});
