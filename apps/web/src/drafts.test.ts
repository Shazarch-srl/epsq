import type { Operation } from "@epsq/core";
import { describe, expect, it } from "vitest";
import { draftSplitPieces } from "./drafts.ts";

const tree = (objectid: string) => ({
  objectid,
  className: "bldg:Building",
  geometries: [],
  children: [],
});
const operation = {
  seq: 1,
  agentId: "editor",
  at: "2026-12-10T10:00:00Z",
};
const split = {
  ...operation,
  name: "split-feature",
  params: { feature: tree("original"), pieces: [tree("new-piece")], notInherited: [] },
} satisfies Operation;

describe("draft split pieces", () => {
  it.each(["draft", "validated"] as const)(
    "identifies the new piece by its object ID in a %s change set",
    (status) => {
      const pieces = draftSplitPieces({ status, operations: [split] });
      expect(pieces.get("new-piece")).toEqual(tree("new-piece"));
      expect(pieces.has("original")).toBe(false);
    },
  );

  it("drops the piece when its split is undone", () => {
    const undo = {
      ...operation,
      seq: 2,
      name: "revert-split",
      params: { objectid: "original" },
    };
    expect(draftSplitPieces({ status: "draft", operations: [split, undo] }).size).toBe(0);
  });

  it.each(["committed", "rejected"] as const)(
    "does not show draft pieces from a %s change set",
    (status) => {
      expect(draftSplitPieces({ status, operations: [split] }).size).toBe(0);
    },
  );
});
