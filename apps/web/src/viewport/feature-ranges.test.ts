import { describe, expect, it } from "vitest";
import {
  chainOf,
  featureIndices,
  featureRanges,
  levelOf,
  nextBehind,
  rootsOf,
  visibleIndices,
} from "./feature-ranges.ts";

const features = [
  { id: 10, objectid: "a", className: "x:Building" },
  { id: 20, objectid: "b", className: "x:Bridge" },
];

/** A building (0) with a wall (1) and a part (2) that has a roof (3) and a wall (4); a tree (5). */
const tree = [
  { id: 100, objectid: "house", className: "x:Building" },
  { id: 101, objectid: "house-wall", className: "x:Wall", parent: 0 },
  { id: 102, objectid: "house-part", className: "x:Part", parent: 0 },
  { id: 103, objectid: "part-roof", className: "x:Roof", parent: 2 },
  { id: 104, objectid: "part-wall", className: "x:Wall", parent: 2 },
  { id: 200, objectid: "lime", className: "x:Tree" },
];
const nested = { features: tree, featureIndex: Uint32Array.from([1, 1, 3, 3, 4, 4, 5]) };

describe("featureRanges", () => {
  it("finds the contiguous vertices of each feature", () => {
    const featureIndex = Uint32Array.from([0, 0, 0, 1, 1]);
    expect(featureRanges({ features, featureIndex })).toEqual(
      new Map([
        [10, { start: 0, count: 3 }],
        [20, { start: 3, count: 2 }],
      ]),
    );
  });

  it("gives a containing feature the vertices of everything it contains", () => {
    const ranges = featureRanges(nested);
    expect(ranges.get(100)).toEqual({ start: 0, count: 6 });
    expect(ranges.get(102)).toEqual({ start: 2, count: 4 });
    expect(ranges.get(103)).toEqual({ start: 2, count: 2 });
    expect(ranges.get(200)).toEqual({ start: 6, count: 1 });
  });

  it("is empty for an empty batch", () => {
    expect(featureRanges({ features: [], featureIndex: new Uint32Array() }).size).toBe(0);
  });
});

describe("rootsOf and chainOf", () => {
  it("know the top-level feature and the chain down to any feature", () => {
    expect([...rootsOf(nested)]).toEqual([0, 0, 0, 0, 0, 5]);
    expect(chainOf(nested, 4)).toEqual([0, 2, 4]);
    expect(chainOf(nested, 5)).toEqual([5]);
  });
});

describe("visibleIndices", () => {
  const batch = {
    features,
    featureIndex: Uint32Array.from([0, 0, 0, 1, 1, 1]),
    indices: Uint32Array.from([0, 1, 2, 3, 4, 5]),
  };

  it("keeps every triangle when nothing is hidden", () => {
    expect(visibleIndices(batch, new Set())).toBe(batch.indices);
  });

  it("drops the triangles of a hidden class only", () => {
    expect([...visibleIndices(batch, new Set(["x:Bridge"]))]).toEqual([0, 1, 2]);
    expect([...visibleIndices(batch, new Set(["x:Building", "x:Bridge"]))]).toEqual([]);
  });

  it("hides a layer's features with everything they contain", () => {
    const shown = visibleIndices(
      { ...nested, indices: Uint32Array.from([0, 1, 2, 3, 4, 5, 6, 6, 6]) },
      new Set(["x:Building"]),
    );
    expect([...shown]).toEqual([6, 6, 6]);
  });

  it("hides a replaced part with its surfaces, and nothing else", () => {
    const shown = visibleIndices(
      { ...nested, indices: Uint32Array.from([0, 1, 2, 3, 4, 5, 6, 6, 6]) },
      new Set(),
      new Set(["house-part"]),
    );
    expect([...shown]).toEqual([0, 1, 2, 6, 6, 6]);
  });
});

describe("levelOf", () => {
  const click = (owner: number, selected: number | undefined, deep = false, further = true) =>
    levelOf(nested, owner, selected, { deep, further });

  it("selects the top-level feature first", () => {
    expect(click(3, undefined)).toBe(0);
    expect(click(5, 3)).toBe(5);
  });

  it("goes one level further in with each separate click on the selection", () => {
    expect(click(3, 0)).toBe(2);
    expect(click(3, 2)).toBe(3);
    expect(click(3, 3)).toBe(3);
  });

  it("stays on the selection for the second click of a double-click", () => {
    expect(click(3, 0, false, false)).toBe(0);
  });

  it("selects at the selection's level beside it, inside the same container", () => {
    expect(click(1, 2)).toBe(1);
    expect(click(4, 3)).toBe(4);
  });

  it("with a group, picks the member clicked, or beside them at their level", () => {
    const inGroup = (owner: number, group: number[]) =>
      levelOf(nested, owner, group, { deep: false, further: true });
    expect(inGroup(3, [1, 2])).toBe(2);
    expect(inGroup(1, [1, 2])).toBe(1);
    expect(inGroup(3, [1, 5])).toBe(2);
    expect(inGroup(1, [3, 4])).toBe(0);
  });

  it("goes straight to the surface with ⌘ or Ctrl", () => {
    expect(click(4, undefined, true)).toBe(4);
  });
});

describe("featureIndices", () => {
  // One triangle per vertex pair of `nested`: house-wall, part-roof, part-wall, lime.
  const batch = { ...nested, indices: Uint32Array.from([0, 1, 0, 2, 3, 2, 4, 5, 4, 6, 6, 6]) };

  it("keeps the triangles of the features named, with what they contain", () => {
    expect([...featureIndices(batch, new Set(["house-part"]))]).toEqual([2, 3, 2, 4, 5, 4]);
    expect([...featureIndices(batch, new Set(["house"]))]).toEqual([0, 1, 0, 2, 3, 2, 4, 5, 4]);
  });

  it("keeps nothing when nothing is named", () => {
    expect([...featureIndices(batch, new Set())]).toEqual([]);
    expect([...featureIndices(batch, new Set(["elsewhere"]))]).toEqual([]);
  });
});

describe("nextBehind", () => {
  it("goes to the feature behind the selected one along the line of sight", () => {
    expect(nextBehind([4, 4, 7, 9], 4)).toBe(7);
  });

  it("cycles back to the nearest after the last", () => {
    expect(nextBehind([4, 7], 7)).toBe(4);
  });

  it("selects what lies behind the nearest when the selection is not on the line", () => {
    expect(nextBehind([4, 4, 7], 2)).toBe(7);
    expect(nextBehind([4, 7], undefined)).toBe(7);
  });

  it("selects the nearest when nothing lies behind it", () => {
    expect(nextBehind([4, 4], undefined)).toBe(4);
  });

  it("selects nothing when nothing is on the line", () => {
    expect(nextBehind([], 4)).toBeUndefined();
  });
});
