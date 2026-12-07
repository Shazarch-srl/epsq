import { describe, expect, it } from "vitest";
import { isPresetShape, MAKERS, makerOf, presetsOf } from "./makers.ts";
import { DEFAULT_SHAPE } from "./tool-inputs.ts";

/**
 * Keys the 3D view and the panels already use (ViewportPanel, ModelTree, layout), and the
 * rectangle and guides while drawing (new-feature, ViewportPanel).
 */
const TAKEN = ["j", "h", "v", "i", "f", "a", "t", "n", "x", "p", "c", "s", "m", "?", "/", "[", "]"];

describe("MAKERS", () => {
  it("gives every tool its own key, clear of the other tools' keys", () => {
    const keys = MAKERS.map((m) => m.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.filter((k) => TAKEN.includes(k))).toEqual([]);
  });

  it("finds a tool by how it draws and what it makes", () => {
    const [first] = MAKERS;
    expect(first && makerOf(first.kind, first.className)).toBe(first);
    expect(makerOf("tree", first?.className ?? "")).toBeUndefined();
  });
});

describe("presetsOf", () => {
  it("starts point tools from a preset and outline tools from none", () => {
    for (const maker of MAKERS) {
      const presets = presetsOf(maker);
      expect(presets.length > 0, maker.className).toBe(
        maker.kind === "tree" || maker.kind === "object",
      );
    }
  });

  it("shows a preset as chosen while the fields hold its sizes, turned or not", () => {
    const furniture = MAKERS.find((m) => m.kind === "object");
    const [bench] = furniture ? presetsOf(furniture) : [];
    if (bench === undefined) throw new Error("the furniture tool has presets");
    const shape = { ...DEFAULT_SHAPE, ...bench.fields, rotation: "30" };
    expect(isPresetShape(bench, shape)).toBe(true);
    expect(isPresetShape(bench, { ...shape, height: "0.5" })).toBe(false);
  });
});
