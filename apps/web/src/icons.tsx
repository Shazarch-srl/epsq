/**
 * Gromatica's one icon set (docs/ux/guidelines.md, "One icon set"): drawn on a 20 px grid with
 * 1.5 px round strokes in `currentColor`; fills only for state. One icon, one meaning.
 */
import type { CSSProperties, ReactNode } from "react";

const PATHS = {
  /** The pointer: select and inspect. */
  select: <path d="M5 3.5v12l3.2-3.1 2.3 4.6 2-1-2.3-4.5H15z" />,
  /** A house: a new building. */
  building: <path d="M3.5 9.5 10 4l6.5 5.5M5.5 8v8.5h9V8M8.5 16.5v-4h3v4" />,
  /** An outlined parcel with its corners: a new area. */
  parcel: (
    <>
      <path d="M4 6.5 11 3.5l5 5-2.5 8-9-2z" />
      <circle cx="4" cy="6.5" r="1.25" fill="currentColor" />
      <circle cx="16" cy="8.5" r="1.25" fill="currentColor" />
    </>
  ),
  /** Into a tray: bring something in from outside. */
  import: <path d="M10 3v9m-3.5-3.5L10 12l3.5-3.5M3.5 12.5v3a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-3" />,
  /** Corners around a block: frame the selection. */
  frame: (
    <>
      <path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4" />
      <rect x="7.5" y="7.5" width="5" height="5" rx="0.75" />
    </>
  ),
  /** Corners around a skyline: show the whole area. */
  area: (
    <path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4M6.5 13.5v-3l2-1.5v4.5m0-3h2v3m0-5 2.5-1.5 1 1v5.5" />
  ),
  /** A square seen from straight above, an arrow down into it: the top (plan) view. */
  top: (
    <>
      <rect x="4" y="8" width="12" height="8.5" rx="1.5" />
      <path d="M10 2.5v7.5m-2.5-2.5L10 10l2.5-2.5" />
    </>
  ),
  /** A compass needle, filled half to the north. */
  north: (
    <>
      <path d="M10 3 13.5 10h-7z" fill="currentColor" />
      <path d="M10 17 6.5 10h7z" />
    </>
  ),
  /** An open eye: a layer is shown. */
  eye: (
    <>
      <path d="M2.5 10s2.75-5 7.5-5 7.5 5 7.5 5-2.75 5-7.5 5-7.5-5-7.5-5z" />
      <circle cx="10" cy="10" r="2.25" />
    </>
  ),
  /** A struck-out eye: a layer is hidden. */
  hidden: <path d="M2.5 10s2.75-5 7.5-5 7.5 5 7.5 5-2.75 5-7.5 5-7.5-5-7.5-5zM4 16 16 4" />,
  /** A filled dot in a dashed ring: this one alone. */
  isolate: (
    <>
      <circle cx="10" cy="10" r="6.5" strokeDasharray="2 2.1" />
      <circle cx="10" cy="10" r="2.5" fill="currentColor" />
    </>
  ),
  /** A window with its left panel marked: fold or unfold the left panel. */
  "fold-left": (
    <>
      <rect x="3.5" y="4.5" width="13" height="11" rx="1.5" />
      <path d="M8 4.5v11" />
    </>
  ),
  /** A window with its right panel marked: fold or unfold the right panel. */
  "fold-right": (
    <>
      <rect x="3.5" y="4.5" width="13" height="11" rx="1.5" />
      <path d="M12 4.5v11" />
    </>
  ),
  /** A window with its bottom panel marked: fold or unfold the bottom panel. */
  "fold-bottom": (
    <>
      <rect x="3.5" y="4.5" width="13" height="11" rx="1.5" />
      <path d="M3.5 11.5h13" />
    </>
  ),
  /** A question in a circle: help. */
  help: (
    <>
      <circle cx="10" cy="10" r="6.75" />
      <path d="M7.9 8a2.1 2.1 0 1 1 3 1.9c-.6.3-.9.8-.9 1.4v.4" />
      <circle cx="10" cy="14" r="0.4" fill="currentColor" />
    </>
  ),
} as const satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

/** An icon from the set; decorative, so the control around it carries the name. */
export function Icon(props: { readonly name: IconName; readonly style?: CSSProperties }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 20 20"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={props.style}
    >
      {PATHS[props.name]}
    </svg>
  );
}
