import { Fragment } from "react";
import { shortcutLabel } from "../commands.tsx";
import { useHelp } from "../help.tsx";
import type { Tool } from "./ToolBar.tsx";

/** The keys and gestures of the 3D view and its tools: the shortcut sheet where you are. */
export function NavigationHelp(props: {
  readonly tools: readonly Tool[];
  readonly onClose: () => void;
}) {
  const help = useHelp();
  return (
    <section id="viewport-help" className="viewport-overlay viewport-help" aria-label="Keys">
      <dl>
        <dt>Drag</dt>
        <dd>Navigate: turn around the point in the middle · Select: draw a box</dd>
        <dt>Alt+drag</dt>
        <dd>The other of the two, while Alt is held</dd>
        <dt>Right-drag, arrows</dt>
        <dd>Move across the ground</dd>
        <dt>Scroll or pinch</dt>
        <dd>Zoom towards the pointer</dd>
        <dt>Keyboard focus</dt>
        <dd>The arrow keys move the view when this label is shown</dd>
        <dt>Click · double-click</dt>
        <dd>Select a feature · and fly to it</dd>
        <dt>Alt+click</dt>
        <dd>Select what lies behind, such as a building's base; again goes further</dd>
        <dt>Right-click, Shift+F10</dt>
        <dd>The selection's menu: its tools, view and details; a right-drag still moves</dd>
        <dt>Shift+click, Shift+box</dt>
        <dd>Add to the selection, or take out</dd>
        <dt>
          <kbd>⌘A</kbd> / <kbd>Ctrl+A</kbd>
        </dt>
        <dd>Select every feature shown</dd>
        {props.tools.map((tool) => (
          <Fragment key={tool.name}>
            <dt>
              <kbd>{shortcutLabel(tool)}</kbd>
            </dt>
            <dd>{tool.name}</dd>
          </Fragment>
        ))}
        <dt>
          <kbd>N</kbd>
        </dt>
        <dd>Face north</dd>
        <dt>
          <kbd>⌘K</kbd> / <kbd>Ctrl+K</kbd>
        </dt>
        <dd>Ask EPSq</dd>
      </dl>
      <div className="viewport-help-actions">
        <button type="button" className="link-button" onClick={() => help.open("view")}>
          More about the 3D view
        </button>
        <button type="button" className="button" onClick={props.onClose}>
          Close
        </button>
      </div>
    </section>
  );
}
