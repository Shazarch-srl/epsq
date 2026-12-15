/**
 * Where the panels' tabs are (docs/ux/guidelines.md, "Panels"): two docks, one each side of
 * the 3D view, each a row of columns; a column holds some of the four tabs in an order, one of
 * them in front. A tab can join another column or open a column of its own beside one; a
 * column left without tabs goes, and a dock without columns takes no room. A dock folds as a
 * whole. Pure, so the editor's layout keeps it and its tests read it.
 */

export type Tab = "model" | "change-set" | "inspector" | "assistant";
export type Side = "left" | "right";

export interface Column {
  /** Its tabs in the order they are shown, never none. */
  readonly tabs: readonly Tab[];
  /** The tab in front: one of `tabs`. */
  readonly front: Tab;
  /** Its width, in pixels. */
  readonly width: number;
}

export interface Dock {
  /** Its columns from left to right. */
  readonly columns: readonly Column[];
  /** False when folded to a rail. */
  readonly open: boolean;
}

export type Docks = Readonly<Record<Side, Dock>>;

/** Where a tab goes. */
export type Placement =
  /** Into the column holding `into`, before the tab `before` there or last. */
  | { readonly into: Tab; readonly before?: Tab | undefined }
  /** Into a new column next to the one holding `beside`, on its `edge`. */
  | { readonly beside: Tab; readonly edge: "before" | "after" }
  /** Into the column of `side` next to the 3D view, or a new one there. */
  | { readonly side: Side };

export interface TabMove {
  readonly tab: Tab;
  readonly to: Placement;
}

export const SIDES: readonly Side[] = ["left", "right"];
export const TABS: readonly Tab[] = ["model", "change-set", "inspector", "assistant"];
export const MIN_WIDTH = 220;
export const MAX_WIDTH = 560;
export const DEFAULT_WIDTH = 320;
/** What a folded dock's rail takes, as `--rail-width` in the design tokens. */
export const RAIL_WIDTH = 40;
/** The 3D view keeps at least this much of the window while the docks fit around it. */
export const MIN_VIEW_WIDTH = 360;

/** What exists and what changes on the left; the selection and the Assistant on the right. */
export const FIRST_DOCKS: Docks = {
  left: {
    columns: [{ tabs: ["model", "change-set"], front: "model", width: DEFAULT_WIDTH }],
    open: true,
  },
  right: {
    columns: [{ tabs: ["inspector", "assistant"], front: "inspector", width: DEFAULT_WIDTH }],
    open: true,
  },
};

/** A width a column accepts. */
export const clampWidth = (width: number) =>
  Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));

/** The other side. */
export const across = (side: Side): Side => (side === "left" ? "right" : "left");

/** The index of the column of `dock`, on `side`, next to the 3D view. */
export const innerIndex = (dock: Dock, side: Side) =>
  side === "left" ? dock.columns.length - 1 : 0;

/** Where `tab` is: its side and its column's index there. */
export function locate(docks: Docks, tab: Tab): { readonly side: Side; readonly index: number } {
  for (const side of SIDES) {
    const index = docks[side].columns.findIndex((column) => column.tabs.includes(tab));
    if (index >= 0) return { side, index };
  }
  throw new Error(`The docks hold no ${tab} tab`);
}

/** The dock that holds `tab`. */
export const sideOf = (docks: Docks, tab: Tab): Side => locate(docks, tab).side;

/** The column that holds `tab`. */
export function columnOf(docks: Docks, tab: Tab): Column {
  const { side, index } = locate(docks, tab);
  return nth(docks[side].columns, index);
}

/** Whether `tab` is in sight: in front in its column, in an unfolded dock. */
export function inSight(docks: Docks, tab: Tab): boolean {
  return docks[sideOf(docks, tab)].open && columnOf(docks, tab).front === tab;
}

/** Brings `tab` in front of its column, unfolding its dock. */
export function bringToFront(docks: Docks, tab: Tab): Docks {
  const changed = withColumn(docks, tab, (column) => ({ ...column, front: tab }));
  return opened(changed, sideOf(docks, tab));
}

/** Folds the dock on `side`, all its columns, or unfolds it. */
export function toggleDock(docks: Docks, side: Side): Docks {
  return { ...docks, [side]: { ...docks[side], open: !docks[side].open } };
}

/** Sets the width of the column holding `tab`, kept within what columns accept. */
export function resizeColumn(docks: Docks, tab: Tab, width: number): Docks {
  return withColumn(docks, tab, (column) => ({ ...column, width: clampWidth(width) }));
}

/**
 * Moves `tab` where `to` says and brings it in front there, unfolding that dock. Its old
 * column brings the next tab in front, or the one before it, and goes if it is left empty.
 * Placed before itself, or beside or into a column it holds alone, a tab stays where it is.
 */
export function moveTab(docks: Docks, move: TabMove): Docks {
  const { tab } = move;
  let to = move.to;
  if ("into" in to && to.before === tab) return bringToFront(docks, tab);
  const anchor = "into" in to ? to.into : "beside" in to ? to.beside : undefined;
  if (anchor === tab) {
    // Its own column, named by the tab: another of its tabs names it once the tab has left.
    const [other] = columnOf(docks, tab).tabs.filter((t) => t !== tab);
    if (other === undefined) return bringToFront(docks, tab);
    to = "into" in to ? { ...to, into: other } : { ...to, beside: other };
  }
  const lifted = lift(docks, tab);
  if ("into" in to) return placeInto(lifted, tab, to);
  const alone: Column = { tabs: [tab], front: tab, width: DEFAULT_WIDTH };
  if ("beside" in to) {
    const { side, index } = locate(lifted, to.beside);
    const at = index + (to.edge === "after" ? 1 : 0);
    const columns = lifted[side].columns.toSpliced(at, 0, alone);
    return opened({ ...lifted, [side]: { ...lifted[side], columns } }, side);
  }
  const dock = lifted[to.side];
  const inner = dock.columns[innerIndex(dock, to.side)];
  if (inner === undefined) {
    return opened({ ...lifted, [to.side]: { ...dock, columns: [alone] } }, to.side);
  }
  return placeInto(lifted, tab, { into: inner.front });
}

/** `docks`, which do not hold `tab`, with it in front in the column `to` names. */
function placeInto(
  docks: Docks,
  tab: Tab,
  to: { readonly into: Tab; readonly before?: Tab | undefined },
): Docks {
  const placed = withColumn(docks, to.into, (column) => {
    const at = to.before === undefined ? -1 : column.tabs.indexOf(to.before);
    const tabs = at < 0 ? [...column.tabs, tab] : column.tabs.toSpliced(at, 0, tab);
    return { ...column, tabs, front: tab };
  });
  return opened(placed, sideOf(placed, tab));
}

/** The tabs back where the editor first lays them out. */
export const putBack = (): Docks => FIRST_DOCKS;

/** Whether `docks` are as the editor first lays them out, widths and folds aside. */
export const asFirstLaidOut = (docks: Docks): boolean =>
  SIDES.every((side) => tabsOf(docks[side]) === tabsOf(FIRST_DOCKS[side]));

/**
 * How the docks are drawn in a window `width` wide, so the 3D view keeps its room. Columns
 * narrow alike, down to their least width; when even that is too wide, the dock with the most
 * columns shows them as one, its tab in front the one of theirs brought in front last
 * (`recent`, latest first). What is kept is left as it is.
 */
export function fit(docks: Docks, width: number, recent: readonly Tab[]): Docks {
  const room = width - MIN_VIEW_WIDTH;
  let shown = docks;
  for (
    let side = crowded(shown);
    least(shown) > room && side !== undefined;
    side = crowded(shown)
  ) {
    shown = { ...shown, [side]: { ...shown[side], columns: [merged(shown[side], recent)] } };
  }
  const rails = SIDES.filter((s) => !shown[s].open && shown[s].columns.length > 0).length;
  const wanted = SIDES.filter((s) => shown[s].open).reduce((sum, s) => sum + widthOf(shown[s]), 0);
  const free = room - rails * RAIL_WIDTH;
  if (wanted <= free) return shown;
  const scale = free / wanted;
  const narrowed = (dock: Dock): Dock => ({
    ...dock,
    columns: dock.columns.map((c) => ({
      ...c,
      width: Math.max(MIN_WIDTH, Math.floor(c.width * scale)),
    })),
  });
  return { left: narrowed(shown.left), right: narrowed(shown.right) };
}

/**
 * The docks kept from an earlier visit, as `saved` holds them; the first layout when they are
 * missing or not a whole layout. A dock kept before columns, with its tabs and width, becomes
 * one column.
 */
export function restoreDocks(saved: unknown): Docks {
  if (!isRecord(saved)) return FIRST_DOCKS;
  const left = dockFrom(saved.left);
  const right = dockFrom(saved.right);
  if (left === undefined || right === undefined) return FIRST_DOCKS;
  const placed = [left, right].flatMap((dock) => dock.columns.flatMap((c) => c.tabs));
  const whole = placed.length === TABS.length && TABS.every((tab) => placed.includes(tab));
  return whole ? { left, right } : FIRST_DOCKS;
}

/** Whether `value` names one of the tabs. */
export const isTab = (value: unknown): value is Tab => TABS.includes(value as Tab);

/** `docks` without `tab`: its column brings another tab in front, or goes when left empty. */
function lift(docks: Docks, tab: Tab): Docks {
  const { side, index } = locate(docks, tab);
  const column = nth(docks[side].columns, index);
  const at = column.tabs.indexOf(tab);
  const tabs = column.tabs.filter((t) => t !== tab);
  const columns =
    tabs.length === 0
      ? docks[side].columns.toSpliced(index, 1)
      : docks[side].columns.with(index, {
          ...column,
          tabs,
          front: column.front === tab ? nth(tabs, Math.min(at, tabs.length - 1)) : column.front,
        });
  return { ...docks, [side]: { ...docks[side], columns } };
}

/** `docks` with the column holding `tab` changed by `change`. */
function withColumn(docks: Docks, tab: Tab, change: (column: Column) => Column): Docks {
  const { side, index } = locate(docks, tab);
  const columns = docks[side].columns.with(index, change(nth(docks[side].columns, index)));
  return { ...docks, [side]: { ...docks[side], columns } };
}

const opened = (docks: Docks, side: Side): Docks => ({
  ...docks,
  [side]: { ...docks[side], open: true },
});

/** The width the docks take with every column at its least. */
function least(docks: Docks): number {
  return SIDES.reduce((sum, side) => {
    const dock = docks[side];
    if (dock.columns.length === 0) return sum;
    return sum + (dock.open ? dock.columns.length * MIN_WIDTH : RAIL_WIDTH);
  }, 0);
}

/** The open dock with the most columns, the right one on a tie; none when no dock has two. */
function crowded(docks: Docks): Side | undefined {
  const [left, right] = [docks.left, docks.right].map((d) => (d.open ? d.columns.length : 0));
  if (left === undefined || right === undefined || Math.max(left, right) < 2) return undefined;
  return right >= left ? "right" : "left";
}

/** The columns of `dock` shown as one, as wide as the widest. */
function merged(dock: Dock, recent: readonly Tab[]): Column {
  const fronts = dock.columns.map((c) => c.front);
  return {
    tabs: dock.columns.flatMap((c) => c.tabs),
    front: recent.find((tab) => fronts.includes(tab)) ?? nth(fronts, 0),
    width: Math.max(...dock.columns.map((c) => c.width)),
  };
}

const widthOf = (dock: Dock) => dock.columns.reduce((sum, c) => sum + c.width, 0);

const tabsOf = (dock: Dock) => dock.columns.map((c) => c.tabs.join()).join("|");

/** The `index`th item, which the caller knows is there. */
function nth<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`No item at ${index} of ${items.length}`);
  return item;
}

function dockFrom(value: unknown): Dock | undefined {
  if (!isRecord(value)) return undefined;
  const open = value.open !== false;
  if (!Array.isArray(value.columns)) {
    // Kept before columns: the dock's tabs are its one column.
    if (!Array.isArray(value.tabs)) return undefined;
    if (value.tabs.length === 0) return { columns: [], open };
    const column = columnFrom(value);
    return column === undefined ? undefined : { columns: [column], open };
  }
  const columns = value.columns.map(columnFrom);
  return columns.every((c) => c !== undefined) ? { columns, open } : undefined;
}

function columnFrom(value: unknown): Column | undefined {
  if (!isRecord(value) || !Array.isArray(value.tabs)) return undefined;
  const tabs = value.tabs.filter(isTab);
  const [first] = tabs;
  if (first === undefined || tabs.length !== value.tabs.length) return undefined;
  return {
    tabs,
    front: isTab(value.front) && tabs.includes(value.front) ? value.front : first,
    width: typeof value.width === "number" ? clampWidth(value.width) : DEFAULT_WIDTH,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
