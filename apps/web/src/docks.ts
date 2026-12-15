/**
 * Where the panels' tabs are (docs/ux/guidelines.md, "Panels"): two docks, one each side of
 * the 3D view, each holding some of the four tabs in an order, one of them in front. A tab can
 * move to the other dock or along its own; a dock left without tabs takes no room. Pure, so
 * the editor's layout keeps it and its tests read it.
 */

export type Tab = "model" | "change-set" | "inspector" | "assistant";
export type Side = "left" | "right";

export interface Dock {
  /** Its tabs in the order they are shown. */
  readonly tabs: readonly Tab[];
  /** The tab in front: one of `tabs`, undefined only when there are none. */
  readonly front: Tab | undefined;
  /** Its width when unfolded, in pixels. */
  readonly width: number;
  /** False when folded to a rail. */
  readonly open: boolean;
}

export type Docks = Readonly<Record<Side, Dock>>;

export const TABS: readonly Tab[] = ["model", "change-set", "inspector", "assistant"];
export const MIN_WIDTH = 220;
export const MAX_WIDTH = 560;
export const DEFAULT_WIDTH = 320;

/** What exists and what changes on the left; the selection and the Assistant on the right. */
export const FIRST_DOCKS: Docks = {
  left: { tabs: ["model", "change-set"], front: "model", width: DEFAULT_WIDTH, open: true },
  right: { tabs: ["inspector", "assistant"], front: "inspector", width: DEFAULT_WIDTH, open: true },
};

/** A tab going to the dock on `to`, before the tab `before` there or last. */
export interface TabMove {
  readonly tab: Tab;
  readonly to: Side;
  readonly before?: Tab | undefined;
}

/** A width a dock accepts. */
export const clampWidth = (width: number) =>
  Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));

/** The other side. */
export const across = (side: Side): Side => (side === "left" ? "right" : "left");

/** The dock that holds `tab`. */
export const sideOf = (docks: Docks, tab: Tab): Side =>
  docks.left.tabs.includes(tab) ? "left" : "right";

/** Whether `tab` is in sight: in front in an unfolded dock. */
export const inSight = (docks: Docks, tab: Tab): boolean => {
  const dock = docks[sideOf(docks, tab)];
  return dock.open && dock.front === tab;
};

/** Brings `tab` in front, unfolding its dock. */
export function bringToFront(docks: Docks, tab: Tab): Docks {
  const side = sideOf(docks, tab);
  return { ...docks, [side]: { ...docks[side], front: tab, open: true } };
}

/** Folds the dock on `side`, or unfolds it. */
export function toggleDock(docks: Docks, side: Side): Docks {
  return { ...docks, [side]: { ...docks[side], open: !docks[side].open } };
}

/** Sets the width of the dock on `side`, kept within what docks accept. */
export function resizeDock(docks: Docks, side: Side, width: number): Docks {
  return { ...docks, [side]: { ...docks[side], width: clampWidth(width) } };
}

/**
 * Moves `tab` to the dock on `to`, before the tab `before` there or last, and brings it in
 * front there. Its old dock brings the next tab in front, or the one before it. Dropped on
 * itself, a tab stays where it is.
 */
export function moveTab(docks: Docks, move: TabMove): Docks {
  const { tab, to, before } = move;
  if (before === tab) return bringToFront(docks, tab);
  const from = sideOf(docks, tab);
  const source = docks[from];
  const at = source.tabs.indexOf(tab);
  const left = source.tabs.filter((t) => t !== tab);
  const front = source.front === tab ? left[Math.min(at, left.length - 1)] : source.front;
  const emptied = { ...docks, [from]: { ...source, tabs: left, front } };
  const target = emptied[to];
  const index = before === undefined ? -1 : target.tabs.indexOf(before);
  const tabs =
    index < 0
      ? [...target.tabs, tab]
      : [...target.tabs.slice(0, index), tab, ...target.tabs.slice(index)];
  return { ...emptied, [to]: { ...target, tabs, front: tab, open: true } };
}

/** The tabs back where the editor first lays them out, each dock keeping its width. */
export function putBack(docks: Docks): Docks {
  return {
    left: { ...FIRST_DOCKS.left, width: docks.left.width },
    right: { ...FIRST_DOCKS.right, width: docks.right.width },
  };
}

/** Whether `docks` are as the editor first lays them out, widths and folds aside. */
export const asFirstLaidOut = (docks: Docks): boolean =>
  (["left", "right"] as const).every(
    (side) => docks[side].tabs.join() === FIRST_DOCKS[side].tabs.join(),
  );

/**
 * The docks kept from an earlier visit, as `saved` holds them; the first layout when they are
 * missing or not a whole layout, such as one kept by an older editor.
 */
export function restoreDocks(saved: unknown): Docks {
  if (!isRecord(saved)) return FIRST_DOCKS;
  const left = dockFrom(saved.left);
  const right = dockFrom(saved.right);
  if (left === undefined || right === undefined) return FIRST_DOCKS;
  const placed = [...left.tabs, ...right.tabs];
  const whole = placed.length === TABS.length && TABS.every((tab) => placed.includes(tab));
  return whole ? { left, right } : FIRST_DOCKS;
}

function dockFrom(value: unknown): Dock | undefined {
  if (!isRecord(value) || !Array.isArray(value.tabs)) return undefined;
  const tabs = value.tabs.filter(isTab);
  if (tabs.length !== value.tabs.length) return undefined;
  const front = isTab(value.front) && tabs.includes(value.front) ? value.front : tabs[0];
  return {
    tabs,
    front,
    width: typeof value.width === "number" ? clampWidth(value.width) : DEFAULT_WIDTH,
    open: value.open !== false,
  };
}

/** Whether `value` names one of the tabs. */
export const isTab = (value: unknown): value is Tab => TABS.includes(value as Tab);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
