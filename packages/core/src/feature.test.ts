import { describe, expect, it } from "vitest";
import { type FeatureVersionRecord, valueOrigin } from "./feature.ts";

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

  it("falls back to the oldest version for values Gromatica never changed", () => {
    expect(valueOrigin(history, 3, "bldg:roofType")?.id).toBe(1);
  });

  it("knows nothing of versions not in the history", () => {
    expect(valueOrigin(history, 99, "core:name")).toBeUndefined();
  });
});
