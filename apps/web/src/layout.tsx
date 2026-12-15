/**
 * The panels (docs/ux/guidelines.md, "Panels"): two docks beside the 3D view, each holding
 * some of the four tabs (`docks.ts`). A dock is resized by dragging its edge or with the arrow
 * keys and folded to a rail to give the 3D view the room; a tab is brought in front, moved to
 * the other dock, or the docks put back as first laid out. All is kept between visits.
 */
import { type CSSProperties, useCallback, useState } from "react";
import { type Command, usePublishCommands } from "./commands.tsx";
import {
  across,
  asFirstLaidOut,
  bringToFront,
  DEFAULT_WIDTH,
  type Docks,
  FIRST_DOCKS,
  inSight,
  MAX_WIDTH,
  MIN_WIDTH,
  moveTab,
  putBack,
  resizeDock,
  restoreDocks,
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
  readonly docks: Docks;
  /** CSS variables the frame's grid reads. */
  readonly style: CSSProperties;
  /** The tab being dragged, while one is. */
  readonly dragging: Tab | undefined;
  drag(tab: Tab | undefined): void;
  resize(side: Side, width: number): void;
  toggle(side: Side): void;
  /** Brings `tab` in front, unfolding its dock. */
  show(tab: Tab): void;
  move(move: TabMove): void;
  /** What a tab's own menu offers: moving it, putting the docks back. */
  tabCommands(tab: Tab): readonly Command[];
}

/** The docks, with commands to fold them, show the Assistant and move the tabs. */
export function useLayout(): Layout {
  const [docks, setDocks] = useState<Docks>(load);
  const [dragging, drag] = useState<Tab>();
  const change = useCallback((how: (docks: Docks) => Docks) => {
    setDocks((current) => {
      const next = how(current);
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const show = useCallback((tab: Tab) => change((d) => bringToFront(d, tab)), [change]);
  const toggle = useCallback((side: Side) => change((d) => toggleDock(d, side)), [change]);
  const move = useCallback((m: TabMove) => change((d) => moveTab(d, m)), [change]);
  const moveCommand = (tab: Tab): Command => {
    const to = across(sideOf(docks, tab));
    return {
      name: `Move ${TAB_SPECS[tab].name} to ${DOCK_NAMES[to]}`,
      run: () => move({ tab, to }),
    };
  };
  const reset: Command = {
    name: "Put the panels back as first laid out",
    unavailable: asFirstLaidOut(docks) ? "The panels are as first laid out." : undefined,
    run: () => change(putBack),
  };
  const assistantShown = inSight(docks, "assistant");
  // Out of sight, the Inspector is where the selection's context menu sends you to read it.
  const showInspector: Command = {
    name: "Show the Inspector",
    icon: sideOf(docks, "inspector") === "left" ? "fold-left" : "fold-right",
    menu: { place: "inspect", label: "Show Inspector" },
    run: () => show("inspector"),
  };
  usePublishCommands("layout", [
    ...(["left", "right"] as const).map((side) => foldCommand(docks, side, () => toggle(side))),
    {
      name: assistantShown ? "Hide the Assistant" : "Show the Assistant",
      key: ASSISTANT_KEY,
      run: () => (assistantShown ? toggle(sideOf(docks, "assistant")) : show("assistant")),
    },
    ...(inSight(docks, "inspector") ? [] : [showInspector]),
    ...TABS.map(moveCommand),
    reset,
  ]);
  return {
    docks,
    style: {
      "--left-width": width(docks, "left", dragging),
      "--right-width": width(docks, "right", dragging),
    } as CSSProperties,
    dragging,
    drag,
    resize: (side, w) => change((d) => resizeDock(d, side, w)),
    toggle,
    show,
    move,
    tabCommands: (tab) => [moveCommand(tab), reset],
  };
}

/** The command that folds the dock on `side` or unfolds it, with its key. */
function foldCommand(docks: Docks, side: Side, run: () => void): Command {
  const dock = docks[side];
  const name = DOCK_NAMES[side];
  return {
    name: `${dock.open ? "Fold" : "Unfold"} ${name}`,
    key: KEYS[side],
    unavailable: dock.tabs.length === 0 ? `${name} has no tabs: move one there first.` : undefined,
    run,
  };
}

/**
 * How wide the dock on `side` is drawn: its width, a rail when folded, nothing without tabs
 * unless a tab is being dragged, which needs somewhere to drop it.
 */
function width(docks: Docks, side: Side, dragging: Tab | undefined): string {
  const dock = docks[side];
  if (dock.tabs.length === 0) return dragging === undefined ? "0px" : "var(--rail-width)";
  return dock.open ? `${dock.width}px` : "var(--rail-width)";
}

function load(): Docks {
  try {
    return restoreDocks(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return FIRST_DOCKS;
  }
}

/**
 * The inner edge of a dock: drag it, or focus it and use the arrow keys; a double click puts
 * the dock back to its first width.
 */
export function Splitter(props: {
  readonly side: Side;
  readonly width: number;
  readonly onResize: (width: number) => void;
}) {
  const { side, width, onResize } = props;
  const name = DOCK_NAMES[side];
  // Dragging right widens the left panel and narrows the right one.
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
