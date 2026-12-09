import { describe, expect, it } from "vitest";
import { type Highlight, markedIn, paintStates, selectedDrafts, tintOf } from "./feature-paint.ts";
import { parsePalette } from "./viewport-palette.ts";

/** A building (0) with a wall (1) and a part (2) that has a roof (3); a tree (4). */
const tree = [
  { id: 100, objectid: "house", className: "x:Building" },
  { id: 101, objectid: "house-wall", className: "x:Wall", parent: 0 },
  { id: 102, objectid: "house-part", className: "x:Part", parent: 0 },
  { id: 103, objectid: "part-roof", className: "x:Roof", parent: 2 },
  { id: 200, objectid: "lime", className: "x:Tree" },
];

const nothing: Highlight = {
  selected: undefined,
  group: new Set(),
  hovered: undefined,
  marked: new Map(),
};

const palette = parsePalette({
  background: "#ffffff",
  ground: "#eeeeee",
  groundLight: "#dddddd",
  sunlight: "#fffff0",
  terrain: "#ccbbaa",
  surface: "#cccccc",
  roof: "#aa6655",
  opening: "#335577",
  edge: "#222222",
  grid: "#999999",
  hover: "#88aaff",
  selection: "#0055ff",
  error: "#ff0000",
  warning: "#ffaa00",
  info: "#0088ff",
  draft: "#00aa55",
  snapTarget: "#ff00ff",
  before: "#555555",
  reference: "#aa00aa",
});

describe("paintStates", () => {
  it("covers the tree from its root and stops at the next top-level feature", () => {
    expect([...paintStates(tree, 0, nothing).keys()]).toEqual([0, 1, 2, 3]);
  });

  it("selects what the selected feature contains", () => {
    const states = paintStates(tree, 0, { ...nothing, selected: 102 });
    expect(states.get(1)?.sel).toBe(false);
    expect(states.get(2)?.sel).toBe(true);
    expect(states.get(3)?.sel).toBe(true);
  });

  it("selects the features of a group", () => {
    const states = paintStates(tree, 0, { ...nothing, group: new Set([101]) });
    expect(states.get(1)?.sel).toBe(true);
    expect(states.get(2)?.sel).toBe(false);
  });

  it("does not hover the selection itself", () => {
    const states = paintStates(tree, 0, { ...nothing, selected: 100, hovered: 100 });
    expect(states.get(0)).toEqual({ sel: true, hov: false });
  });

  it("hovers inside the selection", () => {
    const states = paintStates(tree, 0, { ...nothing, selected: 100, hovered: 102 });
    expect(states.get(3)).toEqual({ sel: true, hov: true });
  });

  it("passes a finding down to what the marked feature contains", () => {
    const states = paintStates(tree, 0, { ...nothing, marked: new Map([[102, "error"]]) });
    expect(states.get(1)?.mark).toBeUndefined();
    expect(states.get(3)?.mark).toBe("error");
  });
});

describe("tintOf", () => {
  it("leaves a surface of nothing highlighted in its base colour", () => {
    expect(tintOf({ sel: false, hov: false }, palette)).toBeUndefined();
  });

  it("tints the selection deeper where the pointer is inside it", () => {
    const [, plain = 0] = tintOf({ sel: true, hov: false }, palette) ?? [];
    const [color, hovered = 0] = tintOf({ sel: true, hov: true }, palette) ?? [];
    expect(color).toBe(palette.selection);
    expect(hovered).toBeGreaterThan(plain);
  });

  it("puts the selection before a finding", () => {
    expect(tintOf({ sel: true, hov: false, mark: "error" }, palette)?.[0]).toBe(palette.selection);
    expect(tintOf({ sel: false, hov: false, mark: "error" }, palette)?.[0]).toBe(palette.error);
  });
});

describe("selectedDrafts", () => {
  it("highlights the selected draft and what it directly holds", () => {
    expect(selectedDrafts(tree, "house-part")).toEqual([false, false, true, true, false]);
  });

  it("highlights nothing when no draft is selected", () => {
    expect(selectedDrafts(tree, undefined)).toEqual([false, false, false, false, false]);
  });
});

describe("markedIn", () => {
  it("finds the marked features by FEATURE id", () => {
    const marks = new Map([
      ["part-roof", "warning" as const],
      ["elsewhere", "error" as const],
    ]);
    expect(markedIn({ features: tree }, marks)).toEqual(new Map([[103, "warning"]]));
  });
});
