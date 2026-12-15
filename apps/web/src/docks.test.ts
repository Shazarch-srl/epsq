import { describe, expect, it } from "vitest";
import {
  asFirstLaidOut,
  bringToFront,
  FIRST_DOCKS,
  inSight,
  MAX_WIDTH,
  moveTab,
  putBack,
  resizeDock,
  restoreDocks,
  sideOf,
  toggleDock,
} from "./docks.ts";

describe("docks", () => {
  it("first lays out Model and Changes on the left, the Inspector and the Assistant on the right", () => {
    expect(FIRST_DOCKS.left.tabs).toEqual(["model", "change-set"]);
    expect(FIRST_DOCKS.right.tabs).toEqual(["inspector", "assistant"]);
    expect(inSight(FIRST_DOCKS, "inspector")).toBe(true);
    expect(inSight(FIRST_DOCKS, "assistant")).toBe(false);
  });

  it("brings a tab in front and unfolds its dock", () => {
    const folded = toggleDock(FIRST_DOCKS, "right");
    const docks = bringToFront(folded, "assistant");
    expect(docks.right).toMatchObject({ front: "assistant", open: true });
    expect(docks.left).toBe(FIRST_DOCKS.left);
  });

  it("does not show a tab whose dock is folded", () => {
    expect(inSight(toggleDock(FIRST_DOCKS, "left"), "model")).toBe(false);
  });

  it("moves a tab to the other dock, last and in front, and unfolds it", () => {
    const docks = moveTab(toggleDock(FIRST_DOCKS, "left"), { tab: "assistant", to: "left" });
    expect(docks.left).toMatchObject({
      tabs: ["model", "change-set", "assistant"],
      front: "assistant",
      open: true,
    });
    expect(docks.right.tabs).toEqual(["inspector"]);
    expect(sideOf(docks, "assistant")).toBe("left");
  });

  it("puts a moved tab before the one it is dropped on", () => {
    const docks = moveTab(FIRST_DOCKS, { tab: "inspector", to: "left", before: "change-set" });
    expect(docks.left.tabs).toEqual(["model", "inspector", "change-set"]);
  });

  it("reorders a tab within its dock", () => {
    const docks = moveTab(FIRST_DOCKS, { tab: "assistant", to: "right", before: "inspector" });
    expect(docks.right.tabs).toEqual(["assistant", "inspector"]);
    expect(docks.right.front).toBe("assistant");
  });

  it("leaves a tab dropped on itself where it is", () => {
    const docks = moveTab(FIRST_DOCKS, { tab: "change-set", to: "left", before: "change-set" });
    expect(docks.left).toMatchObject({ tabs: ["model", "change-set"], front: "change-set" });
  });

  it("brings the next tab in front where the tab in front leaves", () => {
    const docks = moveTab(FIRST_DOCKS, { tab: "model", to: "right" });
    expect(docks.left).toMatchObject({ tabs: ["change-set"], front: "change-set" });
  });

  it("keeps the tab in front where another tab leaves", () => {
    const docks = moveTab(FIRST_DOCKS, { tab: "change-set", to: "right" });
    expect(docks.left.front).toBe("model");
  });

  it("leaves a dock without tabs with none in front", () => {
    const once = moveTab(FIRST_DOCKS, { tab: "model", to: "right" });
    const docks = moveTab(once, { tab: "change-set", to: "right" });
    expect(docks.left).toMatchObject({ tabs: [], front: undefined });
    expect(docks.right.tabs).toHaveLength(4);
  });

  it("keeps widths within what docks accept", () => {
    expect(resizeDock(FIRST_DOCKS, "left", 2000).left.width).toBe(MAX_WIDTH);
  });

  it("tells a moved layout from the first one, whatever the widths and folds", () => {
    expect(asFirstLaidOut(resizeDock(toggleDock(FIRST_DOCKS, "left"), "right", 400))).toBe(true);
    expect(asFirstLaidOut(moveTab(FIRST_DOCKS, { tab: "assistant", to: "left" }))).toBe(false);
  });

  it("puts the tabs back where they were first, keeping the widths and unfolding the docks", () => {
    const moved = toggleDock(
      moveTab(resizeDock(FIRST_DOCKS, "right", 420), { tab: "model", to: "right" }),
      "left",
    );
    const back = putBack(moved);
    expect(asFirstLaidOut(back)).toBe(true);
    expect(back.right.width).toBe(420);
    expect(back.left.open).toBe(true);
  });

  it("restores the docks kept from an earlier visit", () => {
    const moved = moveTab(FIRST_DOCKS, { tab: "assistant", to: "left" });
    expect(restoreDocks(JSON.parse(JSON.stringify(moved)))).toEqual(moved);
  });

  it("restores the first layout when what was kept misses or repeats a tab", () => {
    const missing = { ...FIRST_DOCKS, right: { ...FIRST_DOCKS.right, tabs: ["inspector"] } };
    const repeated = { ...FIRST_DOCKS, right: { ...FIRST_DOCKS.right, tabs: ["model"] } };
    expect(restoreDocks(missing)).toBe(FIRST_DOCKS);
    expect(restoreDocks(repeated)).toBe(FIRST_DOCKS);
    expect(restoreDocks(null)).toBe(FIRST_DOCKS);
    expect(restoreDocks({ left: { tabs: ["shelf"] }, right: FIRST_DOCKS.right })).toBe(FIRST_DOCKS);
  });
});
