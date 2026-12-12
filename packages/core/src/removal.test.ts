import { describe, expect, it } from "vitest";
import { parseOperation } from "./operations.ts";
import { collectRemovals } from "./removal.ts";
import { compensation } from "./undo.ts";

const removal = { name: "remove-feature", params: { objectid: "B1", baseVersion: 8 } } as const;
const revert = { name: "revert-removal", params: { objectid: "B1" } } as const;

describe("removing a feature", () => {
  it("pins the proposal to a stored version", () => {
    expect(parseOperation(removal.name, removal.params)).toEqual({ ok: true, value: removal });
    expect(parseOperation(removal.name, { objectid: "B1" })).toMatchObject({
      ok: false,
      error: { code: "invalid-params" },
    });
  });

  it("undoes and reinstates a pending removal through the journal", () => {
    expect(compensation([], removal)).toEqual([revert]);
    expect(collectRemovals([removal, revert]).size).toBe(0);
    expect(compensation([removal], revert)).toEqual([removal]);
    expect(collectRemovals([removal, revert, removal]).get("B1")).toEqual(removal.params);
  });
});
