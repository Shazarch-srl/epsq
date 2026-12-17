import { describe, expect, it } from "vitest";
import { SURFACE_CLASS_CHANGE } from "./creation.ts";
import {
  collectCreations,
  collectEdits,
  collectMerges,
  collectPropertyEdits,
  collectReshapes,
  collectSplits,
  collectSurfaceClasses,
  MAX_EVIDENCE,
  MAX_OBJECTIDS,
  namedFeatures,
  parseOperation,
  pendingReshape,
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

  it("keeps the evidence of a set-property, trimmed", () => {
    const params = { objectids: ["a"], property: "bldg:function", values: [code("1000")] };
    expect(parseOperation("set-property", { ...params, evidence: " Register, entry 12 " })).toEqual(
      {
        ok: true,
        value: { name: "set-property", params: { ...params, evidence: "Register, entry 12" } },
      },
    );
  });

  it.each([
    ["empty", " "],
    ["not text", 12],
    ["longer than a reference", "x".repeat(MAX_EVIDENCE + 1)],
  ])("refuses evidence that is %s", (_, evidence) => {
    const params = { objectids: ["a"], property: "bldg:function", values: [], evidence };
    const parsed = parseOperation("set-property", params);
    expect(parsed.ok || parsed.error).toMatchObject({ message: expect.stringMatching(/evidence/) });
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

describe("pendingReshape", () => {
  const tree = (objectid: string) => ({
    objectid,
    className: "bldg:Building",
    geometries: [],
    children: [],
  });
  const by = (tool: string) => ({
    name: "reshape-feature",
    params: { feature: tree("p"), generator: { tool, version: "1", inputs: {} } },
  });

  it("gives the tree a tool made, for that tool to continue", () => {
    expect(pendingReshape([by("epsq openings")], "p", "epsq openings")).toEqual(tree("p"));
    expect(pendingReshape([by("epsq openings")], "q", "epsq openings")).toBeUndefined();
  });

  it("says when another tool reshaped the feature", () => {
    expect(pendingReshape([by("epsq roof")], "p", "epsq openings")).toBe("other");
  });
});

describe("collectSurfaceClasses", () => {
  const tree = { objectid: "p", className: "bldg:Building", geometries: [], children: [] };
  const classed = (classes: unknown) => ({
    name: "reshape-feature",
    params: { feature: tree, generator: { ...SURFACE_CLASS_CHANGE, inputs: { classes } } },
  });

  it("reads the classes the surface class tool gave a feature's surfaces", () => {
    const journal = [classed({ s1: "con:GroundSurface" }), classed({ s1: "con:RoofSurface" })];
    expect(collectSurfaceClasses(journal)).toEqual(
      new Map([["p", new Map([["s1", "con:RoofSurface"]])]]),
    );
  });

  it("forgets them when another kind of reshape replaces the tree", () => {
    const journal = [
      classed({ s1: "con:GroundSurface" }),
      { name: "reshape-feature", params: { feature: tree } },
    ];
    expect(collectSurfaceClasses(journal).size).toBe(0);
  });

  it("refuses recorded classes that are not class names", () => {
    expect(() => collectSurfaceClasses([classed({ s1: 3 })])).toThrow("not class names");
  });
});

describe("collectSplits", () => {
  const tree = (objectid: string) => ({
    objectid,
    className: "bldg:BuildingPart",
    geometries: [],
    children: [],
  });
  const split = (objectid: string, piece: string) => ({
    name: "split-feature",
    params: {
      feature: tree(objectid),
      pieces: [tree(piece)],
      notInherited: ["core:externalReference"],
    },
  });
  const set = (objectid: string) => ({
    name: "set-property",
    params: { objectids: [objectid], property: "bldg:function", values: [code("1000")] },
  });

  it("keeps the last split per feature; a reshape of it replaces the split, and back", () => {
    expect([...collectSplits([split("p", "a"), split("p", "b")]).keys()]).toEqual(["p"]);
    expect(collectSplits([split("p", "a"), split("p", "b")]).get("p")?.pieces[0]?.objectid).toBe(
      "b",
    );
    const reshape = { name: "reshape-feature", params: { feature: tree("p") } };
    expect(collectSplits([split("p", "a"), reshape]).size).toBe(0);
    expect(collectReshapes([split("p", "a"), reshape]).size).toBe(1);
    expect(collectReshapes([reshape, split("p", "a")]).size).toBe(0);
    expect(
      collectSplits([split("p", "a"), { name: "revert-split", params: { objectid: "p" } }]).size,
    ).toBe(0);
  });

  it("drops the edits of pieces that go with their split", () => {
    expect(collectEdits([split("p", "a"), set("a")]).has("a")).toBe(true);
    expect(collectEdits([split("p", "a"), set("a"), split("p", "b")]).has("a")).toBe(false);
    const reverted = [
      split("p", "a"),
      set("a"),
      { name: "revert-split", params: { objectid: "p" } },
    ];
    expect(collectEdits(reverted).size).toBe(0);
    expect(collectEdits([split("p", "a"), set("p"), split("p", "b")]).has("p")).toBe(true);
  });

  it("refuses a split without pieces, with repeated objectids or unqualified names", () => {
    const params = (patch: object) => ({ ...split("p", "a").params, ...patch });
    expect(parseOperation("split-feature", params({})).ok).toBe(true);
    expect(parseOperation("split-feature", params({ pieces: [] })).ok).toBe(false);
    expect(parseOperation("split-feature", params({ pieces: [tree("p")] })).ok).toBe(false);
    expect(parseOperation("split-feature", params({ notInherited: ["ref"] })).ok).toBe(false);
    expect(parseOperation("split-feature", params({ notInherited: undefined })).ok).toBe(false);
    expect(parseOperation("revert-split", {}).ok).toBe(false);
  });
});

describe("collectMerges", () => {
  const tree = (objectid: string) => ({
    objectid,
    className: "bldg:BuildingPart",
    geometries: [],
    children: [],
  });
  const merge = (objectid: string, merged: string[]) => ({
    name: "merge-features",
    params: { feature: tree(objectid), merged },
  });

  it("keeps the last merge into a feature; any later reshape, split or merge replaces it", () => {
    expect(collectMerges([merge("p", ["q"])]).get("p")?.merged).toEqual(["q"]);
    const reshape = { name: "reshape-feature", params: { feature: tree("p") } };
    expect(collectMerges([merge("p", ["q"]), reshape]).size).toBe(0);
    expect(collectReshapes([reshape, merge("p", ["q"])]).size).toBe(0);
    expect(
      collectMerges([merge("p", ["q"]), { name: "revert-split", params: { objectid: "p" } }]).size,
    ).toBe(1);
    expect(
      collectMerges([merge("p", ["q"]), { name: "revert-merge", params: { objectid: "p" } }]).size,
    ).toBe(0);
  });

  it("refuses a merge of nothing, of the feature into itself, or of one feature twice", () => {
    expect(parseOperation("merge-features", merge("p", ["q"]).params).ok).toBe(true);
    expect(parseOperation("merge-features", merge("p", []).params).ok).toBe(false);
    expect(parseOperation("merge-features", merge("p", ["p"]).params).ok).toBe(false);
    expect(parseOperation("merge-features", merge("p", ["q", "q"]).params).ok).toBe(false);
    expect(parseOperation("revert-merge", {}).ok).toBe(false);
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

  it("keeps the evidence of the operation that set each value last", () => {
    const edits = collectPropertyEdits([
      {
        name: "set-property",
        params: { objectids: ["a", "b"], property: "bldg:function", values: [], evidence: "p. 4" },
      },
      { name: "set-property", params: { objectids: ["b"], property: "bldg:function", values: [] } },
    ]);
    expect(edits.get("a")?.get("bldg:function")).toEqual({ values: [], evidence: "p. 4" });
    expect(edits.get("b")?.get("bldg:function")).toEqual({ values: [] });
  });

  it("refuses a journal entry that is not a valid operation", () => {
    expect(() => collectEdits([{ name: "set-property", params: {} }])).toThrow(/invalid operation/);
  });
});

describe("namedFeatures", () => {
  it("names the features an operation edits, makes, merges and replaces, each once", () => {
    const params = (p: object) => ({ params: p as Readonly<Record<string, unknown>> });
    expect(namedFeatures(params({ objectids: ["A", "B"], property: "x:y" }))).toEqual(["A", "B"]);
    expect(
      namedFeatures(
        params({ feature: { objectid: "M" }, merged: ["M", "N"], pieces: [{ objectid: "P" }] }),
      ),
    ).toEqual(["M", "P", "N"]);
    expect(namedFeatures(params({ objectid: "C", newObjectid: "D" }))).toEqual(["C", "D"]);
  });
});
