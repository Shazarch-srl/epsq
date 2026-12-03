import { describe, expect, it } from "vitest";
import { featureRanges } from "./feature-ranges.ts";

const features = [
  { id: 10, objectid: "a" },
  { id: 20, objectid: "b" },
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
