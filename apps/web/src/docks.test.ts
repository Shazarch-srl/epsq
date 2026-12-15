import { describe, expect, it } from "vitest";
import {
  asFirstLaidOut,
  bringToFront,
  DEFAULT_WIDTH,
  type Docks,
  FIRST_DOCKS,
  fit,
  inSight,
  MAX_WIDTH,
  MIN_VIEW_WIDTH,
  MIN_WIDTH,
  moveTab,
  RAIL_WIDTH,
  resizeColumn,
  restoreDocks,
  sideOf,
  toggleDock,
} from "./docks.ts";

/** Each dock's columns as their tabs, the one in front starred. */
const shape = (docks: Docks) => ({
  left: docks.left.columns.map((c) => c.tabs.map((t) => (t === c.front ? `${t}*` : t))),
  right: docks.right.columns.map((c) => c.tabs.map((t) => (t === c.front ? `${t}*` : t))),
});

/** The Inspector and the Assistant side by side on the right. */
const sideBySide = moveTab(FIRST_DOCKS, {
  tab: "assistant",
  to: { beside: "inspector", edge: "after" },
});

describe("docks", () => {
  it("first lays out Model and Changes on the left, the Inspector and the Assistant on the right", () => {
    expect(shape(FIRST_DOCKS)).toEqual({
      left: [["model*", "change-set"]],
      right: [["inspector*", "assistant"]],
    });
    expect(inSight(FIRST_DOCKS, "inspector")).toBe(true);
    expect(inSight(FIRST_DOCKS, "assistant")).toBe(false);
  });

  it("brings a tab in front of its column and unfolds its dock", () => {
    const docks = bringToFront(toggleDock(FIRST_DOCKS, "right"), "assistant");
    expect(shape(docks).right).toEqual([["inspector", "assistant*"]]);
    expect(docks.right.open).toBe(true);
  });

  it("folds a dock with all its columns", () => {
    const folded = toggleDock(sideBySide, "right");
    expect(inSight(folded, "inspector")).toBe(false);
    expect(inSight(folded, "assistant")).toBe(false);
  });

  it("puts a tab in a column of its own beside another, so both are in sight", () => {
    expect(shape(sideBySide).right).toEqual([["inspector*"], ["assistant*"]]);
    expect(inSight(sideBySide, "inspector")).toBe(true);
    expect(inSight(sideBySide, "assistant")).toBe(true);
  });

  it("opens a new column on the edge it is dropped on", () => {
    const docks = moveTab(FIRST_DOCKS, {
      tab: "change-set",
      to: { beside: "model", edge: "before" },
    });
    expect(shape(docks).left).toEqual([["change-set*"], ["model*"]]);
  });

  it("puts a tab into another column, before the tab it is dropped on", () => {
    const docks = moveTab(FIRST_DOCKS, {
      tab: "inspector",
      to: { into: "model", before: "change-set" },
    });
    expect(shape(docks)).toEqual({
      left: [["model", "inspector*", "change-set"]],
      right: [["assistant*"]],
    });
  });

  it("removes the column a tab leaves empty", () => {
    const docks = moveTab(sideBySide, { tab: "assistant", to: { into: "inspector" } });
    expect(shape(docks).right).toEqual([["inspector", "assistant*"]]);
  });

  it("reorders a tab within its column", () => {
    const docks = moveTab(FIRST_DOCKS, {
      tab: "assistant",
      to: { into: "inspector", before: "inspector" },
    });
    expect(shape(docks).right).toEqual([["assistant*", "inspector"]]);
  });

  it("moves a tab last in its own column when dropped on the column", () => {
    const docks = moveTab(FIRST_DOCKS, { tab: "model", to: { into: "model" } });
    expect(shape(docks).left).toEqual([["change-set", "model*"]]);
  });

  it("leaves a tab where it is when placed before itself or beside the column it holds alone", () => {
    expect(
      shape(moveTab(FIRST_DOCKS, { tab: "model", to: { into: "change-set", before: "model" } })),
    ).toEqual(shape(FIRST_DOCKS));
    expect(
      shape(moveTab(sideBySide, { tab: "assistant", to: { beside: "assistant", edge: "after" } })),
    ).toEqual(shape(sideBySide));
  });

  it("takes a tab out of its column into a column of its own", () => {
    const docks = moveTab(FIRST_DOCKS, {
      tab: "change-set",
      to: { beside: "change-set", edge: "after" },
    });
    expect(shape(docks).left).toEqual([["model*"], ["change-set*"]]);
  });

  it("moves a tab to the other dock's column next to the 3D view", () => {
    const docks = moveTab(sideBySide, { tab: "model", to: { side: "right" } });
    expect(shape(docks)).toEqual({
      left: [["change-set*"]],
      right: [["inspector", "model*"], ["assistant*"]],
    });
    expect(sideOf(docks, "model")).toBe("right");
  });

  it("opens a column in a dock without any", () => {
    const empty = moveTab(moveTab(FIRST_DOCKS, { tab: "model", to: { side: "right" } }), {
      tab: "change-set",
      to: { side: "right" },
    });
    expect(empty.left.columns).toEqual([]);
    const docks = moveTab(toggleDock(empty, "left"), { tab: "assistant", to: { side: "left" } });
    expect(shape(docks).left).toEqual([["assistant*"]]);
    expect(docks.left.open).toBe(true);
  });

  it("brings the next tab in front where the tab in front leaves", () => {
    const docks = moveTab(FIRST_DOCKS, { tab: "model", to: { side: "right" } });
    expect(shape(docks).left).toEqual([["change-set*"]]);
  });

  it("keeps column widths within what columns accept", () => {
    expect(resizeColumn(FIRST_DOCKS, "model", 2000).left.columns[0]?.width).toBe(MAX_WIDTH);
  });

  it("tells a moved layout from the first one, whatever the widths and folds", () => {
    expect(asFirstLaidOut(resizeColumn(toggleDock(FIRST_DOCKS, "left"), "inspector", 400))).toBe(
      true,
    );
    expect(asFirstLaidOut(sideBySide)).toBe(false);
  });

  describe("fitting the window", () => {
    it("draws the docks as kept when the window holds them", () => {
      expect(fit(sideBySide, 1920, [])).toBe(sideBySide);
    });

    it("narrows every column alike, not below their least width, to keep the 3D view's room", () => {
      const docks = fit(sideBySide, 1300, []);
      const widths = [...docks.left.columns, ...docks.right.columns].map((c) => c.width);
      expect(widths.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(1300 - MIN_VIEW_WIDTH);
      expect(new Set(widths).size).toBe(1);
      expect(Math.min(...widths)).toBeGreaterThanOrEqual(MIN_WIDTH);
    });

    it("shows a dock's columns as one when even their least width is too wide", () => {
      const docks = fit(sideBySide, 3 * MIN_WIDTH + MIN_VIEW_WIDTH - 1, ["assistant"]);
      expect(shape(docks).right).toEqual([["inspector", "assistant*"]]);
      expect(shape(docks).left).toEqual(shape(sideBySide).left);
    });

    it("puts in front of columns shown as one the tab brought in front last", () => {
      const narrow = 3 * MIN_WIDTH + MIN_VIEW_WIDTH - 1;
      expect(fit(sideBySide, narrow, ["inspector", "assistant"]).right.columns[0]?.front).toBe(
        "inspector",
      );
      expect(fit(sideBySide, narrow, []).right.columns[0]?.front).toBe("inspector");
    });

    it("counts a folded dock as its rail", () => {
      const folded = toggleDock(sideBySide, "right");
      expect(fit(folded, DEFAULT_WIDTH + RAIL_WIDTH + MIN_VIEW_WIDTH, [])).toBe(folded);
    });
  });

  describe("restoring", () => {
    it("restores the docks kept from an earlier visit", () => {
      expect(restoreDocks(JSON.parse(JSON.stringify(sideBySide)))).toEqual(sideBySide);
    });

    it("makes each dock kept before columns one column", () => {
      const kept = {
        left: {
          tabs: ["model", "change-set", "assistant"],
          front: "assistant",
          width: 400,
          open: true,
        },
        right: { tabs: ["inspector"], front: "inspector", width: 300, open: false },
      };
      const docks = restoreDocks(kept);
      expect(shape(docks)).toEqual({
        left: [["model", "change-set", "assistant*"]],
        right: [["inspector*"]],
      });
      expect(docks.left.columns[0]?.width).toBe(400);
      expect(docks.right.open).toBe(false);
    });

    it("restores the first layout when what was kept misses, repeats or misnames a tab", () => {
      const right = (tabs: string[]) => ({
        ...FIRST_DOCKS,
        right: { open: true, columns: [{ tabs, front: tabs[0], width: 300 }] },
      });
      expect(restoreDocks(right(["inspector"]))).toBe(FIRST_DOCKS);
      expect(restoreDocks(right(["inspector", "assistant", "model"]))).toBe(FIRST_DOCKS);
      expect(restoreDocks(right(["inspector", "shelf"]))).toBe(FIRST_DOCKS);
      expect(restoreDocks(right([]))).toBe(FIRST_DOCKS);
      expect(restoreDocks(null)).toBe(FIRST_DOCKS);
    });
  });
});
