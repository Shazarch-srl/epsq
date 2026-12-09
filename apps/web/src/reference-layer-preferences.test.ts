import { describe, expect, it } from "vitest";
import { readLayerIds } from "./reference-layer-preferences.ts";

describe("saved reference layer preferences", () => {
  it("restores only the layer IDs that were saved", () => {
    const saved = readLayerIds(JSON.stringify(["previously-hidden", "another-hidden"]));
    expect(saved).toEqual(new Set(["previously-hidden", "another-hidden"]));
    expect(saved.has("new-import")).toBe(false);
  });

  it("leaves all layers at their defaults when no usable preferences were saved", () => {
    for (const saved of [null, "{", "null", "{}", "[1,null]"]) {
      expect(readLayerIds(saved)).toEqual(new Set());
    }
  });
});
