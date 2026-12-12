import { describe, expect, it } from "vitest";
import { isMenuKey, placeMenu } from "./ContextMenu.tsx";

const bounds = { left: 100, top: 50, right: 900, bottom: 650 };
const size = { width: 200, height: 300 };

describe("placeMenu", () => {
  it("opens below and right of the point when there is room", () => {
    expect(placeMenu({ x: 300, y: 100 }, size, bounds)).toEqual({ left: 300, top: 100 });
  });

  it("flips to the left near the right edge and above near the bottom", () => {
    expect(placeMenu({ x: 850, y: 600 }, size, bounds)).toEqual({ left: 650, top: 300 });
  });

  it("moves along the edge, beside the point, when the other side has no room either", () => {
    expect(placeMenu({ x: 150, y: 300 }, { width: 200, height: 400 }, bounds)).toEqual({
      left: 150,
      top: 250,
    });
  });

  it("starts at the top of the bounds when the menu is taller than they are", () => {
    expect(placeMenu({ x: 150, y: 300 }, { width: 200, height: 700 }, bounds).top).toBe(50);
  });
});

describe("isMenuKey", () => {
  it("takes the Menu key and Shift+F10", () => {
    expect(isMenuKey({ key: "ContextMenu", shiftKey: false })).toBe(true);
    expect(isMenuKey({ key: "F10", shiftKey: true })).toBe(true);
  });

  it("leaves F10 alone without Shift", () => {
    expect(isMenuKey({ key: "F10", shiftKey: false })).toBe(false);
  });
});
