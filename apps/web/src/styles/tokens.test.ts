import { describe, expect, it } from "vitest";
import css from "./tokens.css?raw";

/**
 * WCAG 2.2 AA contrast of the token pairs the UI actually draws (docs/ux/guidelines.md,
 * Accessibility): 4.5:1 for text, 3:1 for marks and controls that also carry text.
 */

function tokens(block: string): Map<string, string> {
  return new Map(
    [...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1] ?? "", m[2] ?? ""]),
  );
}

const light = tokens(css.slice(0, css.indexOf("@media")));
const darkStart = css.indexOf("prefers-color-scheme: dark");
const dark = new Map([
  ...light,
  ...tokens(css.slice(darkStart, css.indexOf("@media", darkStart + 1))),
]);

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** [foreground, background, minimum ratio] */
const PAIRS: [string, string, number][] = [
  ...["bg", "surface"].flatMap((bg): [string, string, number][] => [
    ["text", bg, 4.5],
    ["text-muted", bg, 4.5],
    ["accent", bg, 4.5],
    ["selection", bg, 4.5],
    ["error", bg, 4.5],
    ["warning", bg, 4.5],
    ["info", bg, 4.5],
    ["draft", bg, 4.5],
  ]),
  // Disabled menu labels stay legible on the menu surface.
  ["text-disabled", "surface", 4.5],
  // Text on filled buttons and finding marks.
  ["surface", "accent", 4.5],
  ["surface", "error", 4.5],
  ["surface", "warning", 3],
  ["surface", "info", 3],
  // Focus rings and control borders against what they sit on.
  ["selection", "surface", 3],
  ["selection", "viewport-background", 3],
  // The snap mark while drawing, and a shape as it was before, over the 3D view.
  ["draft", "viewport-background", 3],
  ["before", "viewport-background", 3],
  ["before", "viewport-surface", 3],
  // Snap targets projected over the drawing plane and the model.
  ["text", "viewport-ground", 3],
  ["text", "viewport-surface", 3],
  ["text", "viewport-terrain", 3],
  // Vector map layers over the 3D view's sky, ground and terrain.
  ["viewport-reference", "viewport-background", 3],
  ["viewport-reference", "viewport-ground", 3],
  ["viewport-reference", "viewport-terrain", 3],
  ["before", "surface", 4.5],
  // The reference grid stays legible close to the camera, before it fades into the horizon.
  ["viewport-grid", "viewport-ground", 1.15],
  // Module faces: their mark and CityGML names on the panels and on their own tint.
  ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((n): [string, string, number][] => [
    [`module-${n}`, "surface", 4.5],
    [`module-${n}`, "bg", 4.5],
    [`module-${n}`, `module-${n}-tint`, 4.5],
  ]),
];

describe.each([
  ["light", light],
  ["dark", dark],
])("%s theme", (_, theme) => {
  it.each(PAIRS)("%s on %s reaches %d:1", (fg, bg, min) => {
    const a = theme.get(`color-${fg}`);
    const b = theme.get(`color-${bg}`);
    expect(a, fg).toBeDefined();
    expect(b, bg).toBeDefined();
    expect(contrast(a ?? "", b ?? "")).toBeGreaterThanOrEqual(min);
  });
});
