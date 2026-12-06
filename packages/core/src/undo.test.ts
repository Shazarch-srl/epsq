import { describe, expect, it } from "vitest";
import type { DomainOperation } from "./operations.ts";
import { collectCreations, collectEdits, collectReshapes } from "./operations.ts";
import { compensation, lastCreation } from "./undo.ts";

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
