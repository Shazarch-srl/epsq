import { describe, expect, it } from "vitest";
import { isContextClick } from "./context-click.ts";

const down = { x: 100, y: 100, at: 1000 };

describe("isContextClick", () => {
  it("takes a short, still press for a click", () => {
    expect(isContextClick(down, { x: 100, y: 100, at: 1120 })).toBe(true);
  });

  it("forgives the few pixels a hand moves while clicking", () => {
    expect(isContextClick(down, { x: 103, y: 102, at: 1120 })).toBe(true);
  });

  it("takes a press that moved further for a drag of the view", () => {
    expect(isContextClick(down, { x: 106, y: 100, at: 1120 })).toBe(false);
  });

  it("takes a long press for a drag that did not move", () => {
    expect(isContextClick(down, { x: 100, y: 100, at: 1700 })).toBe(false);
  });
});
