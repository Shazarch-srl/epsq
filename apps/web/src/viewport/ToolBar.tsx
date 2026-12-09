/**
 * The tool bar on the 3D view's left edge (docs/ux/guidelines.md, "Tools you can see"): the
 * tools of the moment as icons, grouped, each with its name and shortcut in a tooltip. Each
 * shows its state: ready, under way (with a mark when it waits in the inspector or has a
 * problem), or unavailable, dimmed, saying why on hover and, when pressed, over the 3D view.
 * A tool with `more` is a slot: it shows the last one used, and its corner mark lists the others.
 */
import { Fragment, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { type Command, shortcutLabel, useRefuse } from "../commands.tsx";
import { ClassTile } from "../face.tsx";
import { Icon, type IconName } from "../icons.tsx";

export interface Tool extends Command {
  readonly icon: IconName;
  readonly pressed?: boolean | undefined;
  /** While under way: its next step waits in the inspector, or it has a problem. */
  readonly attention?: "inspector" | "problem" | undefined;
  /** The tools this slot stands for, listed by its corner mark. */
  readonly more?: readonly Tool[] | undefined;
  /** The class a tool makes: the menu shows its face. */
  readonly className?: string;
  /** Where the slot's menu lists the tool, e.g. the class's module. */
  readonly group?: string;
  /** Settings opened from this tool. */
  readonly panel?: {
    readonly open: boolean;
    readonly close: () => void;
    readonly content: ReactNode;
  };
}

export function ToolBar(props: { readonly groups: readonly (readonly Tool[])[] }) {
  return (
    <div
      className="tool-bar"
      role="toolbar"
      aria-label="Tools"
      aria-orientation="vertical"
      onKeyDown={moveAmongTools}
    >
      {props.groups.map((group, i) => (
        <Fragment key={group[0]?.name ?? i}>
          {i > 0 && <span className="tool-divider" aria-hidden="true" />}
          {group.map((tool) =>
            tool.more === undefined ? (
              <ToolButton key={tool.name} tool={tool} />
            ) : (
              <ToolSlot key="slot" tool={tool} more={tool.more} />
            ),
          )}
        </Fragment>
      ))}
    </div>
  );
}

const MOVES: Record<string, (at: number, count: number) => number> = {
  ArrowDown: (at, count) => (at + 1) % count,
  ArrowUp: (at, count) => (at - 1 + count) % count,
  Home: () => 0,
  End: (_, count) => count - 1,
};

/** Arrows, Home and End move the focus between tools (WAI-ARIA toolbar pattern). */
function moveAmongTools(event: KeyboardEvent<HTMLDivElement>) {
  const move = MOVES[event.key];
  // Inside the slot's open menu the arrows belong to the menu.
  if (move === undefined || (event.target as Element).closest(".tool-menu") !== null) return;
  const tools = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button.tool")];
  const at = tools.indexOf(event.target as HTMLButtonElement);
  if (at < 0) return;
  event.preventDefault();
  tools[move(at, tools.length)]?.focus();
}

function ToolButton(props: { readonly tool: Tool }) {
  const { tool } = props;
  const { panel } = tool;
  const button = useRef<HTMLButtonElement>(null);
  const refuse = useRefuse();
  const tipId = `tool-tip-${tool.icon}`;
  const panelId = `tool-panel-${tool.icon}`;
  // The tool under way is never shown as unavailable, though another start of it is.
  const off = tool.unavailable !== undefined && tool.pressed !== true;
  const state = toolState(tool);
  useEffect(() => {
    if (panel?.open) button.current?.focus();
  }, [panel?.open]);
  const trigger = (
    <button
      ref={button}
      type="button"
      className="tool"
      data-attention={tool.pressed ? tool.attention : undefined}
      aria-label={tool.name}
      aria-keyshortcuts={shortcutLabel(tool)}
      aria-pressed={tool.pressed}
      aria-expanded={panel?.open}
      aria-controls={panel?.open ? panelId : undefined}
      aria-disabled={off || undefined}
      aria-describedby={state === undefined ? undefined : tipId}
      onClick={() => {
        if (tool.unavailable !== undefined) {
          if (off) refuse(tool);
          return;
        }
        if (panel?.open) panel.close();
        else tool.run();
      }}
    >
      <Icon name={tool.icon} />
      <span className="tool-tip" id={tipId} role="tooltip">
        <span className="tool-tip-head">
          <span>{tool.name}</span>
          <kbd className="shortcut">{shortcutLabel(tool)}</kbd>
        </span>
        {state !== undefined && <span className="tool-tip-note">{state}</span>}
      </span>
    </button>
  );
  if (panel === undefined) return trigger;
  return (
    <fieldset
      className="tool-slot"
      aria-label={tool.name}
      onMouseDown={(event) => {
        // Keep the panel open until a label can forward its click to its input.
        if (
          event.target instanceof Element &&
          event.target.closest("label") !== null &&
          event.target.closest("input, button, select, textarea, a") === null
        ) {
          event.preventDefault();
        }
      }}
      onBlur={(event) => {
        if (panel.open && !event.currentTarget.contains(event.relatedTarget)) panel.close();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !panel.open) return;
        event.preventDefault();
        button.current?.focus();
        panel.close();
      }}
    >
      {trigger}
      {panel.open && (
        <div id={panelId} className="tool-menu tool-panel">
          {panel.content}
        </div>
      )}
    </fieldset>
  );
}

/** What the tooltip adds to the name: why the tool is unavailable, or how it is under way. */
function toolState(tool: Tool): string | undefined {
  if (tool.pressed !== true) return tool.unavailable;
  if (tool.unavailable === undefined) return undefined;
  return tool.attention === "problem"
    ? "Under way, with a problem to fix · Esc ends it"
    : tool.attention === "inspector"
      ? "Under way: its next step is in the inspector · Esc ends it"
      : "Under way · Esc ends it";
}

/** The slot's tool, and a menu of every tool it stands for, each with its key. */
function ToolSlot(props: { readonly tool: Tool; readonly more: readonly Tool[] }) {
  const [open, setOpen] = useState(false);
  return (
    <fieldset
      className="tool-slot"
      aria-label="Make a feature"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        setOpen(false);
      }}
    >
      <ToolButton tool={props.tool} />
      <button
        type="button"
        className="tool-more"
        aria-label="More tools that make features"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      {open && (
        <div className="tool-menu" role="menu" aria-label="Make a feature">
          {[...Map.groupBy(props.more, (tool) => tool.group ?? "")].map(([group, tools]) => (
            <fieldset key={group} className="tool-menu-section" aria-label={group || undefined}>
              {group !== "" && (
                <div className="tool-menu-group" aria-hidden="true">
                  {group}
                </div>
              )}
              {tools.map((tool) => (
                <button
                  key={tool.name}
                  type="button"
                  role="menuitem"
                  className="tool-menu-item"
                  aria-disabled={tool.unavailable !== undefined || undefined}
                  title={tool.unavailable}
                  onMouseDown={(event) => {
                    // Keep focus inside the menu when the clicked item cannot act.
                    if (tool.unavailable !== undefined) event.preventDefault();
                  }}
                  onClick={() => {
                    if (tool.unavailable !== undefined) return;
                    setOpen(false);
                    tool.run();
                  }}
                >
                  {tool.className === undefined ? (
                    <Icon name={tool.icon} />
                  ) : (
                    <ClassTile className={tool.className} size="sm" />
                  )}
                  <span>{tool.name}</span>
                  <kbd className="shortcut">{shortcutLabel(tool)}</kbd>
                </button>
              ))}
            </fieldset>
          ))}
        </div>
      )}
    </fieldset>
  );
}
