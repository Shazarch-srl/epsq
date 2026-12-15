import { describe, expect, it } from "vitest";
import type { DomainOperation } from "./operations.ts";
import {
  collectCreations,
  collectEdits,
  collectPropertyEdits,
  collectReshapes,
  collectSplits,
} from "./operations.ts";
import { compensation, lastCreation, undoSteps } from "./undo.ts";

const tree = (objectid: string, className = "con:Thing") => ({
  objectid,
  className,
  geometries: [],
  children: [],
});
const code = (value: string) => [{ type: "core:Code", value }];
/** As a journal holds it: parameters are plain records there. */
const op = (operation: DomainOperation) => ({
  name: operation.name,
  params: operation.params as unknown as Readonly<Record<string, unknown>>,
});

/** Append `operation`, then its compensation: the journal must read as before it. */
function undone(before: DomainOperation[], operation: DomainOperation) {
  const after = [...before, operation, ...compensation(before.map(op), operation)].map(op);
  return {
    edits: collectEdits(after),
    creations: collectCreations(after),
    reshapes: collectReshapes(after),
    splits: collectSplits(after),
  };
}

describe("compensation", () => {
  const set = (objectids: string[], value: string): DomainOperation => ({
    name: "set-property",
    params: { objectids, property: "bldg:function", values: code(value) },
  });

  it("drops a first edit and restores an earlier draft value, per feature", () => {
    const before = [set(["a"], "1000")];
    const { edits } = undone(before, set(["a", "b"], "2000"));
    expect(edits.get("a")?.get("bldg:function")).toEqual(code("1000"));
    expect(edits.has("b")).toBe(false);
  });

  it("brings back the value a revert dropped", () => {
    const before = [set(["a"], "1000")];
    const { edits } = undone(before, {
      name: "revert-property",
      params: { objectids: ["a"], property: "bldg:function" },
    });
    expect(edits.get("a")?.get("bldg:function")).toEqual(code("1000"));
  });

  it("restores an earlier value with the evidence it was given", () => {
    const sourced: DomainOperation = {
      name: "set-property",
      params: {
        objectids: ["a"],
        property: "bldg:function",
        values: code("1000"),
        evidence: "p. 4",
      },
    };
    const after = [sourced, set(["a"], "2000")];
    const journal = [...after, ...compensation([op(sourced)], set(["a"], "2000"))].map(op);
    expect(collectPropertyEdits(journal).get("a")?.get("bldg:function")).toEqual({
      values: code("1000"),
      evidence: "p. 4",
    });
  });

  it("removes a new feature, or puts back the shape a reshape replaced", () => {
    const first: DomainOperation = { name: "create-feature", params: { feature: tree("n") } };
    expect(undone([], first).creations.size).toBe(0);
    const reshaped: DomainOperation = {
      name: "create-feature",
      params: { feature: tree("n", "con:Other") },
    };
    expect(undone([first], reshaped).creations.get("n")?.className).toBe("con:Thing");
  });

  it("brings back a removed feature with the attributes it had", () => {
    const before: DomainOperation[] = [
      { name: "create-feature", params: { feature: tree("n") } },
      set(["n"], "1000"),
    ];
    const { edits, creations } = undone(before, {
      name: "revert-creation",
      params: { objectid: "n" },
    });
    expect(creations.has("n")).toBe(true);
    expect(edits.get("n")?.get("bldg:function")).toEqual(code("1000"));
  });

  it("drops a first reshape of a current feature, or puts back the earlier one", () => {
    const first: DomainOperation = { name: "reshape-feature", params: { feature: tree("p") } };
    expect(undone([], first).reshapes.size).toBe(0);
    const again: DomainOperation = {
      name: "reshape-feature",
      params: { feature: tree("p", "con:Other") },
    };
    expect(undone([first], again).reshapes.get("p")?.className).toBe("con:Thing");
    const reverted: DomainOperation = { name: "revert-reshape", params: { objectid: "p" } };
    expect(undone([first], reverted).reshapes.get("p")?.className).toBe("con:Thing");
    expect(compensation([], reverted)).toEqual([]);
  });

  it("undoes a split: drops it, or brings back the split or reshape it replaced", () => {
    const split = (piece: string): DomainOperation => ({
      name: "split-feature",
      params: { feature: tree("p"), pieces: [tree(piece)], notInherited: [] },
    });
    expect(undone([], split("a")).splits.size).toBe(0);
    expect(undone([split("a")], split("b")).splits.get("p")?.pieces[0]?.objectid).toBe("a");
    const reshape: DomainOperation = { name: "reshape-feature", params: { feature: tree("p") } };
    const afterReshape = undone([reshape], split("a"));
    expect([afterReshape.reshapes.size, afterReshape.splits.size]).toEqual([1, 0]);
    const afterSplit = undone([split("a")], reshape);
    expect([afterSplit.reshapes.size, afterSplit.splits.size]).toEqual([0, 1]);
  });

  it("brings back a reverted split with its pieces' attributes", () => {
    const before: DomainOperation[] = [
      {
        name: "split-feature",
        params: { feature: tree("p"), pieces: [tree("a")], notInherited: [] },
      },
      set(["a"], "1000"),
    ];
    const { edits, splits } = undone(before, { name: "revert-split", params: { objectid: "p" } });
    expect(splits.has("p")).toBe(true);
    expect(edits.get("a")?.get("bldg:function")).toEqual(code("1000"));
    const reshape: DomainOperation = { name: "reshape-feature", params: { feature: tree("p") } };
    expect(undone(before, reshape).edits.get("a")?.get("bldg:function")).toEqual(code("1000"));
    expect(
      compensation(before.map(op), { name: "revert-reshape", params: { objectid: "p" } }),
    ).toEqual([]);
  });

  it("restores a reverted building extension and the attributes of its new part", () => {
    const part = tree("wing", "bldg:BuildingPart");
    const extension: DomainOperation = {
      name: "add-building-parts",
      params: {
        feature: {
          ...tree("building", "bldg:Building"),
          children: [{ property: "bldg:buildingPart", feature: part }],
        },
        baseVersion: 4,
        parts: [part],
        virtual: true,
      },
    };
    const reverted: DomainOperation = {
      name: "revert-building-parts",
      params: { objectid: "building" },
    };
    expect(compensation([], extension)).toEqual([reverted]);
    const before = [extension, set(["wing"], "1000")];
    expect(collectEdits([...before, reverted].map(op)).has("wing")).toBe(false);
    const { edits, reshapes } = undone(before, reverted);
    expect(reshapes.has("building")).toBe(true);
    expect(edits.get("wing")?.get("bldg:function")).toEqual(code("1000"));
  });

  it("undoes a merge, bringing back the split it replaced with its pieces' attributes", () => {
    const merge: DomainOperation = {
      name: "merge-features",
      params: { feature: tree("p"), merged: ["q"] },
    };
    expect(compensation([], merge)).toEqual([{ name: "revert-merge", params: { objectid: "p" } }]);
    const before: DomainOperation[] = [
      {
        name: "split-feature",
        params: { feature: tree("p"), pieces: [tree("a")], notInherited: [] },
      },
      set(["a"], "1000"),
    ];
    const { splits, edits } = undone(before, merge);
    expect(splits.has("p")).toBe(true);
    expect(edits.get("a")?.get("bldg:function")).toEqual(code("1000"));
  });

  it("has nothing to undo when the operation changed nothing", () => {
    expect(compensation([], { name: "revert-creation", params: { objectid: "z" } })).toEqual([]);
  });
});

describe("lastCreation", () => {
  it("finds the last creation of a feature with how it was made", () => {
    const generator = { tool: "t", version: "1", inputs: { n: 2 } };
    const journal = [
      { name: "create-feature", params: { feature: tree("a") } },
      { name: "create-feature", params: { feature: tree("a"), generator } },
    ];
    expect(lastCreation(journal, "a")?.generator).toEqual(generator);
    expect(lastCreation(journal, "b")).toBeUndefined();
  });
});

describe("undoSteps", () => {
  const set = (value: string): DomainOperation => ({
    name: "set-property",
    params: { objectids: ["B1"], property: "bldg:function", values: code(value) },
  });
  const journal = (operations: DomainOperation[]) =>
    operations.map((o, i) => ({ seq: i + 1, ...op(o) }));

  it("takes the change set back to how it was before the step, undoing later ones too", () => {
    const steps = journal([
      set("a"),
      set("b"),
      { name: "create-feature", params: { feature: tree("N1") } },
    ]);
    const undo = undoSteps(steps, 2);
    expect(undo.ok).toBe(true);
    const after = [...steps, ...(undo.ok ? undo.value.map(op) : [])];
    expect(collectEdits(after).get("B1")?.get("bldg:function")).toEqual(code("a"));
    expect(collectCreations(after).has("N1")).toBe(false);
  });

  it("refuses a step the change set does not have", () => {
    expect(undoSteps(journal([set("a")]), 2)).toEqual({
      ok: false,
      error: "There is no step 2: the change set has 1 steps.",
    });
  });
});
