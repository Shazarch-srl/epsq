/**
 * Panel sizes (docs/ux/guidelines.md, "A professional tool, kept minimal"): the side panels (the
 * model panel on the left, the Inspector and the Assistant on the right) can be resized by
 * dragging their edge or with the arrow keys, and every panel can be folded away to give the
 * 3D view the room. Sizes and folds are kept between visits.
 */
import { type CSSProperties, useCallback, useState } from "react";
import { usePublishCommands } from "./commands.tsx";
import { Icon, type IconName } from "./icons.tsx";

const KEY = "epsq.layout";
const MIN = 220;
const MAX = 560;
const DEFAULT = 300;
/** One arrow key press, in pixels; with Shift, four times as much. */
const STEP = 16;
/**
 * The narrowest window that holds the three side panels open beside a usable 3D view; in a
 * narrower one, opening the Assistant folds the model panel.
 */
const ROOMY = 1280;

/** The model panel (left), the Inspector (right) and the Assistant (right of the Inspector). */
export type Panel = "left" | "right" | "assistant";

interface Sizes {
  readonly left: number;
  readonly right: number;
  readonly assistant: number;
  readonly leftOpen: boolean;
  readonly rightOpen: boolean;
  readonly assistantOpen: boolean;
}

// The Assistant starts folded on its rail: the 3D view keeps the room until it is asked for.
const START: Sizes = {
  left: DEFAULT,
  right: DEFAULT,
  assistant: DEFAULT,
  leftOpen: true,
  rightOpen: true,
  assistantOpen: false,
};

/** Each panel's key, which folds and unfolds it. */
const KEYS: Readonly<Record<Panel, string>> = { left: "[", right: "]", assistant: "\\" };

export interface Layout {
  readonly sizes: Sizes;
  /** CSS variables the frame's grid reads. */
  readonly style: CSSProperties;
  resize(panel: Panel, width: number): void;
  toggle(panel: Panel): void;
  /** Unfolds `panel`; the Assistant, in a narrow window, folds the model panel to make room. */
  open(panel: Panel): void;
}

/** A width the panels accept. */
export const clampWidth = (width: number) => Math.round(Math.min(MAX, Math.max(MIN, width)));

/** The layout of the frame, with commands to fold each panel. */
export function useLayout(): Layout {
  const [sizes, setSizes] = useState<Sizes>(load);
  const update = useCallback((patch: Partial<Sizes>) => {
    setSizes((current) => {
      const next = { ...current, ...patch };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const toggle = useCallback(
    (panel: Panel) =>
      setSizes((current) => {
        const next = current[`${panel}Open`]
          ? { ...current, [`${panel}Open`]: false }
          : { ...current, ...unfolding(panel) };
        localStorage.setItem(KEY, JSON.stringify(next));
        return next;
      }),
    [],
  );
  usePublishCommands("layout", [
    {
      name: sizes.leftOpen ? "Fold the model panel" : "Unfold the model panel",
      key: "[",
      run: () => toggle("left"),
    },
    {
      name: sizes.rightOpen ? "Fold the inspector" : "Unfold the inspector",
      key: "]",
      // Folded, the inspector is where the selection's context menu sends you to read it.
      ...(!sizes.rightOpen && {
        icon: "fold-right",
        menu: { place: "inspect", label: "Unfold inspector" },
      }),
      run: () => toggle("right"),
    },
    {
      name: sizes.assistantOpen ? "Fold the assistant" : "Unfold the assistant",
      key: KEYS.assistant,
      run: () => toggle("assistant"),
    },
  ]);
  return {
    sizes,
    style: {
      "--left-width": sizes.leftOpen ? `${sizes.left}px` : "var(--rail-width)",
      "--right-width": sizes.rightOpen ? `${sizes.right}px` : "var(--rail-width)",
      "--assistant-width": sizes.assistantOpen ? `${sizes.assistant}px` : "var(--rail-width)",
    } as CSSProperties,
    resize: (panel, width) => update({ [panel]: clampWidth(width) }),
    toggle,
    open: (panel) => update(unfolding(panel)),
  };
}

/** The folds that unfold `panel`; the Assistant, in a narrow window, folds the model panel. */
function unfolding(panel: Panel): Partial<Sizes> {
  return {
    [`${panel}Open`]: true,
    ...(panel === "assistant" && window.innerWidth < ROOMY ? { leftOpen: false } : {}),
  };
}

function load(): Sizes {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (typeof saved !== "object" || saved === null) return START;
    const s = saved as Partial<Record<keyof Sizes, unknown>>;
    return {
      left: typeof s.left === "number" ? clampWidth(s.left) : DEFAULT,
      right: typeof s.right === "number" ? clampWidth(s.right) : DEFAULT,
      assistant: typeof s.assistant === "number" ? clampWidth(s.assistant) : DEFAULT,
      leftOpen: s.leftOpen !== false,
      rightOpen: s.rightOpen !== false,
      assistantOpen: s.assistantOpen === true,
    };
  } catch {
    return START;
  }
}

/**
 * The inner edge of a side panel: drag it, or focus it and use the arrow keys; a double click
 * puts the panel back to its first width.
 */
export function Splitter(props: {
  readonly side: Panel;
  readonly name: string;
  readonly width: number;
  readonly onResize: (width: number) => void;
}) {
  const { side, width, onResize } = props;
  // Dragging right widens the left panel and narrows the right one.
  const sign = side === "left" ? 1 : -1;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a splitter; <hr> cannot take focus.
    <div
      className={`splitter splitter-${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={`Width of ${props.name}`}
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={width}
      tabIndex={0}
      title={`Drag to resize ${props.name}; double-click for the first width`}
      onDoubleClick={() => onResize(DEFAULT)}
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

/**
 * The button that folds a panel away or brings it back, with its key; the folded Assistant's
 * shows the Assistant's icon, so its rail says what it brings back.
 */
export function FoldButton(props: {
  readonly panel: Panel;
  readonly name: string;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const key = KEYS[props.panel];
  const icon: IconName =
    props.panel === "left"
      ? "fold-left"
      : props.panel === "assistant" && !props.open
        ? "ask"
        : "fold-right";
  const action = `${props.open ? "Fold" : "Unfold"} ${props.name}`;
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
      <Icon name={icon} />
    </button>
  );
}
