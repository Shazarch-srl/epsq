/**
 * Panel sizes (docs/ux/guidelines.md, "A professional tool, kept minimal"): the side panels can
 * be resized by dragging their edge or with the arrow keys, and every panel can be folded away
 * to give the 3D view the room. Sizes and folds are kept between visits.
 */
import { type CSSProperties, useCallback, useState } from "react";
import { usePublishCommands } from "./commands.tsx";
import { Icon } from "./icons.tsx";

const KEY = "gromatica.layout";
const MIN = 220;
const MAX = 560;
const DEFAULT = 300;
/** One arrow key press, in pixels; with Shift, four times as much. */
const STEP = 16;

export type Side = "left" | "right";

interface Sizes {
  readonly left: number;
  readonly right: number;
  readonly leftOpen: boolean;
  readonly rightOpen: boolean;
  readonly bottomOpen: boolean;
}

const START: Sizes = {
  left: DEFAULT,
  right: DEFAULT,
  leftOpen: true,
  rightOpen: true,
  bottomOpen: true,
};

export interface Layout {
  readonly sizes: Sizes;
  /** CSS variables the frame's grid reads. */
  readonly style: CSSProperties;
  resize(side: Side, width: number): void;
  toggle(panel: Side | "bottom"): void;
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
    (panel: Side | "bottom") =>
      setSizes((current) => {
        const flag = `${panel}Open` as const;
        const next = { ...current, [flag]: !current[flag] };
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
      run: () => toggle("right"),
    },
    {
      name: sizes.bottomOpen ? "Fold the bottom panel" : "Unfold the bottom panel",
      run: () => toggle("bottom"),
    },
  ]);
  return {
    sizes,
    style: {
      "--left-width": sizes.leftOpen ? `${sizes.left}px` : "var(--rail-width)",
      "--right-width": sizes.rightOpen ? `${sizes.right}px` : "var(--rail-width)",
    } as CSSProperties,
    resize: (side, width) => update({ [side]: clampWidth(width) }),
    toggle,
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
      leftOpen: s.leftOpen !== false,
      rightOpen: s.rightOpen !== false,
      bottomOpen: s.bottomOpen !== false,
    };
  } catch {
    return START;
  }
}

/**
 * The edge between a side panel and the 3D view: drag it, or focus it and use the arrow keys;
 * a double click puts the panel back to its first width.
 */
export function Splitter(props: {
  readonly side: Side;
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

/** The button that folds a panel away or brings it back, with its key. */
export function FoldButton(props: {
  readonly panel: Side | "bottom";
  readonly name: string;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const key = { left: "[", right: "]", bottom: undefined }[props.panel];
  const action = `${props.open ? "Fold" : "Unfold"} ${props.name}`;
  return (
    <button
      type="button"
      className="panel-fold"
      aria-label={action}
      aria-expanded={props.open}
      aria-keyshortcuts={key}
      title={key === undefined ? action : `${action} (${key})`}
      onClick={props.onToggle}
    >
      <Icon name={props.panel === "bottom" ? "fold-bottom" : `fold-${props.panel}`} />
    </button>
  );
}
