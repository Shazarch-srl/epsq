import { describe, expect, it } from "vitest";
import { featureRanges, visibleIndices } from "./feature-ranges.ts";

const features = [
  { id: 10, objectid: "a", className: "x:Building" },
  { id: 20, objectid: "b", className: "x:Bridge" },
];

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

  it("is empty for an empty batch", () => {
    expect(featureRanges({ features: [], featureIndex: new Uint32Array() }).size).toBe(0);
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
});
