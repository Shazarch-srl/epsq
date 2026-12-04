/**
 * The tool bar over the 3D view (docs/ux/guidelines.md, "Tools you can see"): the tools of the
 * moment as icons, grouped, each with its name and shortcut in a tooltip, and single-key
 * shortcuts that work anywhere on the page except where you type.
 */
import { Fragment, useEffect, useRef } from "react";
import { Icon, type IconName } from "../icons.tsx";

/** Something a single key runs. */
export interface Command {
  /** `KeyboardEvent.key`, lower case for letters. */
  readonly key: string;
  readonly also?: readonly string[] | undefined;
  readonly run: () => void;
  /** Why the command cannot run now; undefined when it can. */
  readonly unavailable?: string | undefined;
}

export interface Tool extends Command {
  readonly name: string;
  readonly icon: IconName;
  readonly pressed?: boolean | undefined;
}

/** Runs `commands` on their keys, unless the person is typing or a dialog is open. */
export function useShortcuts(commands: readonly Command[]) {
  const current = useRef(commands);
  current.current = commands;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (typing(event.target) || document.querySelector("dialog[open]") !== null) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const command = current.current.find((c) => c.key === key || c.also?.includes(key));
      if (command === undefined || command.unavailable !== undefined) return;
      event.preventDefault();
      command.run();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}

export function ToolBar(props: { readonly groups: readonly (readonly Tool[])[] }) {
  return (
    <div className="tool-bar" role="toolbar" aria-label="Tools">
      {props.groups.map((group, i) => (
        <Fragment key={group[0]?.name ?? i}>
          {i > 0 && <span className="tool-divider" aria-hidden="true" />}
          {group.map((tool) => (
            <ToolButton key={tool.name} tool={tool} />
          ))}
        </Fragment>
      ))}
    </div>
  );
}

function ToolButton(props: { readonly tool: Tool }) {
  const { tool } = props;
  const tipId = `tool-tip-${tool.icon}`;
  const off = tool.unavailable !== undefined;
  return (
    <button
      type="button"
      className="tool"
      aria-label={tool.name}
      aria-keyshortcuts={shortcutLabel(tool.key)}
      aria-pressed={tool.pressed}
      aria-disabled={off || undefined}
      aria-describedby={off ? tipId : undefined}
      onClick={() => !off && tool.run()}
    >
      <Icon name={tool.icon} />
      <span className="tool-tip" id={tipId} role="tooltip">
        <span>
          {tool.name} <kbd className="shortcut">{shortcutLabel(tool.key)}</kbd>
        </span>
        {off && <span className="tool-tip-note">{tool.unavailable}</span>}
      </span>
    </button>
  );
}

/** How a key reads in the UI: "B", "?", "Home". */
export const shortcutLabel = (key: string) => (key.length === 1 ? key.toUpperCase() : key);

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !["button", "checkbox", "radio", "submit", "reset", "file"].includes(target.type);
  }
  return target.isContentEditable;
}
