/**
 * Telling a right click, which opens the context menu, from a right drag, which pans the view
 * (docs/ux/guidelines.md, "Context menus").
 */

/** A press and its release: where (client px) and when (ms). */
export interface PressPoint {
  readonly x: number;
  readonly y: number;
  readonly at: number;
}

/** Further than this (px) between press and release, the pointer dragged. */
const CONTEXT_CLICK_DISTANCE = 4;
/** Held longer than this (ms), the press was the start of a drag that did not move. */
const CONTEXT_CLICK_MS = 500;

/** Whether a release ends a click, short and still, rather than a drag of the view. */
export function isContextClick(down: PressPoint, up: PressPoint): boolean {
  return (
    Math.hypot(up.x - down.x, up.y - down.y) <= CONTEXT_CLICK_DISTANCE &&
    up.at - down.at <= CONTEXT_CLICK_MS
  );
}
