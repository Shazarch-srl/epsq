import { describe, expect, it } from "vitest";
import {
  changedProperties,
  type FeatureVersionRecord,
  type PropertyValue,
  proposersOf,
  sameValues,
  valueOrigin,
} from "./feature.ts";

const version = (id: number, properties?: string[]): FeatureVersionRecord => ({
  id,
  ...(properties === undefined
    ? {}
    : {
        changeSet: {
          id: `cs-${id}`,
          intent: "Edit",
          committedBy: "Ada",
          committedAt: "2026-12-03T10:00:00.000Z",
          sources: [],
          properties,
          evidence: {},
          proposedBy: [],
          added: [],
          removed: [],
        },
      }),
});

// Newest first: 3 set the function, 2 set the name, 1 is the imported original.
const history = [version(3, ["bldg:function"]), version(2, ["core:name"]), version(1)];

describe("valueOrigin", () => {
  it("finds the newest version whose change set set the property", () => {
    expect(valueOrigin(history, 3, "bldg:function")?.id).toBe(3);
    expect(valueOrigin(history, 3, "core:name")?.id).toBe(2);
  });

  it("looks only at the version shown and older ones", () => {
    expect(valueOrigin(history, 2, "bldg:function")?.id).toBe(1);
  });

  it("falls back to the oldest version for values EPSq never changed", () => {
    expect(valueOrigin(history, 3, "bldg:roofType")?.id).toBe(1);
  });

  it("knows nothing of versions not in the history", () => {
    expect(valueOrigin(history, 99, "core:name")).toBeUndefined();
  });
});

const value = (name: string, extra: Partial<PropertyValue> = {}): PropertyValue => ({
  id: 1,
  name,
  qualifiers: [],
  children: [],
  ...extra,
});

describe("changedProperties", () => {
  const roof = (code: string, id = 1) =>
    value("bldg:roofType", { id, type: "core:Code", value: code });
  const wall = (objectid: string, id: number) =>
    value("bldg:boundary", {
      id,
      reference: {
        kind: "feature",
        relation: "contains",
        feature: { id, objectid, className: "con:WallSurface" },
      },
    });

  it("lists the properties whose values differ, with both sides", () => {
    expect(changedProperties([roof("9999"), value("core:name")], [roof("3100", 7)])).toEqual([
      { property: "bldg:roofType", before: [roof("9999")], after: [roof("3100", 7)] },
      { property: "core:name", before: [value("core:name")], after: [] },
    ]);
  });

  it("ignores what a commit's copy renews: row ids, geometry ids, order", () => {
    const solid = (id: number) =>
      value("bldg:lod2Solid", { id, reference: { kind: "geometry", id } });
    const before = [roof("1000"), wall("w1", 3), wall("w2", 4), solid(5)];
    const after = [wall("w2", 13), solid(15), wall("w1", 14), roof("1000", 12)];
    expect(changedProperties(before, after)).toEqual([]);
  });

  it("tells a referenced feature by its objectid, and a qualifier or a child", () => {
    expect(sameValues([wall("w1", 3)], [wall("w9", 3)])).toBe(false);
    const height = (uom: string, child?: PropertyValue) =>
      value("con:height", {
        qualifiers: [{ name: "uom", value: uom }],
        children: child === undefined ? [] : [child],
      });
    expect(sameValues([height("m")], [height("ft")])).toBe(false);
    expect(sameValues([height("m", value("con:status"))], [height("m")])).toBe(false);
  });
});

describe("proposersOf", () => {
  const ops = [
    { params: {}, agent: "Ada", kind: "person" as const },
    {
      params: { requestedBy: "Ada", instruction: "Set it" },
      agent: "test m-1",
      kind: "llm" as const,
    },
    { params: {}, agent: "Ada", kind: "person" as const },
  ];

  it("names each proposer once, a model with the person it worked for and their words", () => {
    expect(proposersOf(ops, "Bo")).toEqual([
      { name: "Ada", kind: "person" },
      { name: "test m-1", kind: "llm", requestedBy: "Ada", instruction: "Set it" },
    ]);
    expect(proposersOf(ops, undefined)).toHaveLength(2);
  });

  it("names nobody when the reviewer proposed everything", () => {
    expect(
      proposersOf(
        [ops[0], ops[2]].filter((o) => o !== undefined),
        "Ada",
      ),
    ).toEqual([]);
    expect(proposersOf(ops, "Ada")).toHaveLength(2);
  });
});
