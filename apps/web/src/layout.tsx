/**
 * The panels (docs/ux/guidelines.md, "Panels"): two docks beside the 3D view, each a row of
 * columns of tabs (`docks.ts`). A column is resized by dragging its edge or with the arrow
 * keys; a dock folds to a rail, all its columns at once, to give the 3D view the room. A tab is
 * brought in front, moved into another column or beside one, or the docks put back as first
 * laid out. The layout is kept between visits and drawn to fit the window.
 */
import { type CSSProperties, useCallback, useEffect, useMemo, useState } from "react";
import { type Command, usePublishCommands } from "./commands.tsx";
import {
  across,
  asFirstLaidOut,
  bringToFront,
  columnOf,
  DEFAULT_WIDTH,
  type Docks,
  FIRST_DOCKS,
  fit,
  inSight,
  MAX_WIDTH,
  MIN_WIDTH,
  moveTab,
  type Placement,
  putBack,
  resizeColumn,
  restoreDocks,
  SIDES,
  type Side,
  sideOf,
  TABS,
  type Tab,
  type TabMove,
  toggleDock,
} from "./docks.ts";
import { Icon } from "./icons.tsx";
import { TAB_SPECS } from "./panel-tabs.tsx";

const KEY = "epsq.docks";
/** One arrow key press, in pixels; with Shift, four times as much. */
const STEP = 16;
/** Each dock's key, which folds and unfolds it. */
const KEYS: Readonly<Record<Side, string>> = { left: "[", right: "]" };
/** The key that shows and hides the Assistant, wherever it is. */
const ASSISTANT_KEY = "\\";

/** How the editor names each dock. */
export const DOCK_NAMES: Readonly<Record<Side, string>> = {
  left: "the left panel",
  right: "the right panel",
};

export interface Layout {
  /** The docks as kept. */
  readonly docks: Docks;
  /** The docks as drawn in this window (`fit`). */
  readonly shown: Docks;
  /** CSS variables the frame's grid reads. */
  readonly style: CSSProperties;
  /** The tab being dragged, while one is, and where it would go if dropped now. */
  readonly dragging: Tab | undefined;
  readonly hint: Placement | undefined;
  drag(tab: Tab | undefined): void;
  aim(hint: Placement | undefined): void;
  /** Sets the width of the column holding `tab`. */
  resize(tab: Tab, width: number): void;
  toggle(side: Side): void;
  /** Brings `tab` in front, unfolding its dock. */
  show(tab: Tab): void;
  move(move: TabMove): void;
  /** What a tab's own menu offers: where else it can go, and putting the docks back. */
  tabCommands(tab: Tab): readonly Command[];
}

/** The docks, with commands to fold them, show the Assistant and move the tabs. */
export function useLayout(): Layout {
  const [docks, setDocks] = useState<Docks>(load);
  const [dragging, setDragging] = useState<Tab>();
  const [hint, aim] = useState<Placement>();
  /** The tabs brought in front, latest first, for columns drawn as one. */
  const [recent, setRecent] = useState<readonly Tab[]>([]);
  const windowWidth = useWindowWidth();
  const change = useCallback((how: (docks: Docks) => Docks) => {
    setDocks((current) => {
      const next = how(current);
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const show = useCallback(
    (tab: Tab) => {
      change((d) => bringToFront(d, tab));
      setRecent((r) => [tab, ...r.filter((t) => t !== tab)]);
    },
    [change],
  );
  const toggle = useCallback((side: Side) => change((d) => toggleDock(d, side)), [change]);
  const move = useCallback(
    (m: TabMove) => {
      change((d) => moveTab(d, m));
      setRecent((r) => [m.tab, ...r.filter((t) => t !== m.tab)]);
    },
    [change],
  );
  const drag = useCallback((tab: Tab | undefined) => {
    setDragging(tab);
    aim(undefined);
  }, []);
  const shown = useMemo(() => fit(docks, windowWidth, recent), [docks, windowWidth, recent]);

  const moves = (tab: Tab) => tabMoves(docks, tab, move);
  const reset: Command = {
    name: "Put the panels back as first laid out",
    unavailable: asFirstLaidOut(docks) ? "The panels are as first laid out." : undefined,
    run: () => change(putBack),
  };
  const assistantShown = inSight(shown, "assistant");
  // Out of sight, the Inspector is where the selection's context menu sends you to read it.
  const showInspector: Command = {
    name: "Show the Inspector",
    icon: sideOf(docks, "inspector") === "left" ? "fold-left" : "fold-right",
    menu: { place: "inspect", label: "Show Inspector" },
    run: () => show("inspector"),
  };
  usePublishCommands("layout", [
    ...SIDES.map((side) => foldCommand(docks, side, () => toggle(side))),
    {
      name: assistantShown ? "Hide the Assistant" : "Show the Assistant",
      key: ASSISTANT_KEY,
      run: () => (assistantShown ? toggle(sideOf(docks, "assistant")) : show("assistant")),
    },
    ...(inSight(shown, "inspector") ? [] : [showInspector]),
    ...TABS.flatMap((tab) => moves(tab).main),
    reset,
  ]);
  return {
    docks,
    shown,
    style: {
      "--left-width": drawnWidth(shown, "left", dragging),
      "--right-width": drawnWidth(shown, "right", dragging),
    } as CSSProperties,
    dragging,
    hint,
    drag,
    aim,
    resize: (tab, width) => change((d) => resizeColumn(d, tab, width)),
    toggle,
    show,
    move,
    tabCommands: (tab) => [...moves(tab).main, ...moves(tab).beside, reset],
  };
}

/**
 * Where else `tab` can go, as commands: mainly to the other dock, and into a column of its own
 * when it shares one; then beside or into each other column, named by its tab in front, which
 * only the tab's menu lists.
 */
function tabMoves(
  docks: Docks,
  tab: Tab,
  move: (m: TabMove) => void,
): { readonly main: readonly Command[]; readonly beside: readonly Command[] } {
  const name = TAB_SPECS[tab].name;
  const side = sideOf(docks, tab);
  const own = columnOf(docks, tab);
  /** Toward the 3D view: where a column put beside another goes. */
  const inward = (s: Side) => (s === "left" ? "after" : "before");
  const main: Command[] = [
    {
      name: `Move ${name} to ${DOCK_NAMES[across(side)]}`,
      run: () => move({ tab, to: { side: across(side) } }),
    },
  ];
  if (own.tabs.length > 1) {
    main.push({
      name: `Put ${name} in a column of its own`,
      run: () => move({ tab, to: { beside: tab, edge: side === "left" ? "before" : "after" } }),
    });
  }
  const beside: Command[] = [];
  for (const s of SIDES) {
    for (const column of docks[s].columns) {
      if (column === own) continue;
      const other = TAB_SPECS[column.front].name;
      beside.push(
        {
          name: `Put ${name} beside ${other}`,
          run: () => move({ tab, to: { beside: column.front, edge: inward(s) } }),
        },
        {
          name: `Put ${name} in the ${other} column`,
          run: () => move({ tab, to: { into: column.front } }),
        },
      );
    }
  }
  return { main, beside };
}

/** The command that folds the dock on `side` or unfolds it, with its key. */
function foldCommand(docks: Docks, side: Side, run: () => void): Command {
  const dock = docks[side];
  const name = DOCK_NAMES[side];
  return {
    name: `${dock.open ? "Fold" : "Unfold"} ${name}`,
    key: KEYS[side],
    unavailable:
      dock.columns.length === 0 ? `${name} has no tabs: move one there first.` : undefined,
    run,
  };
}

/**
 * How wide the dock on `side` is drawn: its columns, a rail when folded, nothing without
 * columns unless a tab is being dragged, which needs somewhere to drop it.
 */
function drawnWidth(shown: Docks, side: Side, dragging: Tab | undefined): string {
  const dock = shown[side];
  if (dock.columns.length === 0) return dragging === undefined ? "0px" : "var(--rail-width)";
  if (!dock.open) return "var(--rail-width)";
  return `${dock.columns.reduce((sum, column) => sum + column.width, 0)}px`;
}

/** The window's width, kept current as it is resized. */
function useWindowWidth(): number {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const resized = () => setWidth(window.innerWidth);
    window.addEventListener("resize", resized);
    return () => window.removeEventListener("resize", resized);
  }, []);
  return width;
}

function load(): Docks {
  try {
    return restoreDocks(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return FIRST_DOCKS;
  }
}

/**
 * A column's edge toward the 3D view: drag it, or focus it and use the arrow keys; a double
 * click puts the column back to its first width.
 */
export function Splitter(props: {
  readonly side: Side;
  /** What it resizes, such as "the Inspector column". */
  readonly name: string;
  readonly width: number;
  readonly onResize: (width: number) => void;
}) {
  const { side, name, width, onResize } = props;
  // Dragging right widens a column on the left and narrows one on the right.
  const sign = side === "left" ? 1 : -1;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a splitter; <hr> cannot take focus.
    <div
      className={`splitter splitter-${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={`Width of ${name}`}
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={MAX_WIDTH}
      aria-valuenow={width}
      tabIndex={0}
      title={`Drag to resize ${name}; double-click for the first width`}
      onDoubleClick={() => onResize(DEFAULT_WIDTH)}
      onKeyDown={(event) => {
        const step = (event.shiftKey ? 4 : 1) * STEP;
        const delta = { ArrowLeft: -step, ArrowRight: step }[event.key];
        if (delta === undefined) return;
        event.preventDefault();
        onResize(width + sign * delta);
      }}
      onPointerDown={(event) => {
        const start = event.clientX;
        const target = event.currentTarget;
        target.setPointerCapture(event.pointerId);
        const move = (e: PointerEvent) => onResize(width + sign * (e.clientX - start));
        const up = () => {
          target.removeEventListener("pointermove", move);
          target.removeEventListener("pointerup", up);
        };
        target.addEventListener("pointermove", move);
        target.addEventListener("pointerup", up);
      }}
    />
  );
}

/** The button that folds a dock to its rail or unfolds it, with its key. */
export function FoldButton(props: {
  readonly side: Side;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const key = KEYS[props.side];
  const action = `${props.open ? "Fold" : "Unfold"} ${DOCK_NAMES[props.side]}`;
  return (
    <button
      type="button"
      className="panel-fold"
      aria-label={action}
      aria-expanded={props.open}
      aria-keyshortcuts={key}
      title={`${action} (${key})`}
      onClick={props.onToggle}
    >
      <Icon name={props.side === "left" ? "fold-left" : "fold-right"} />
    </button>
  );
}
