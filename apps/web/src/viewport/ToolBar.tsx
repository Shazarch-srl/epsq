/**
 * The tool bar on the 3D view's left edge (docs/ux/guidelines.md, "Tools you can see"): the
 * tools of the moment as icons, grouped, each with its name and shortcut in a tooltip. A tool
 * with `more` is a slot: it shows the last one used, and its corner mark lists the others.
 */
import { Fragment, useState } from "react";
import { type Command, shortcutLabel } from "../commands.tsx";
import { ClassTile } from "../face.tsx";
import { Icon, type IconName } from "../icons.tsx";

export interface Tool extends Command {
  readonly icon: IconName;
  readonly pressed?: boolean | undefined;
  /** The tools this slot stands for, listed by its corner mark. */
  readonly more?: readonly Tool[] | undefined;
  /** The class a tool makes: the menu shows its face. */
  readonly className?: string;
  /** Where the slot's menu lists the tool, e.g. the class's module. */
  readonly group?: string;
}

export function ToolBar(props: { readonly groups: readonly (readonly Tool[])[] }) {
  return (
    <div className="tool-bar" role="toolbar" aria-label="Tools">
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

function ToolButton(props: { readonly tool: Tool }) {
  const { tool } = props;
  const tipId = `tool-tip-${tool.icon}`;
  const off = tool.unavailable !== undefined;
  return (
    <button
      type="button"
      className="tool"
      aria-label={tool.name}
      aria-keyshortcuts={shortcutLabel(tool)}
      aria-pressed={tool.pressed}
      aria-disabled={off || undefined}
      aria-describedby={off ? tipId : undefined}
      onClick={() => !off && tool.run()}
    >
      <Icon name={tool.icon} />
      <span className="tool-tip" id={tipId} role="tooltip">
        <span className="tool-tip-head">
          <span>{tool.name}</span>
          <kbd className="shortcut">{shortcutLabel(tool)}</kbd>
        </span>
        {off && <span className="tool-tip-note">{tool.unavailable}</span>}
      </span>
    </button>
  );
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
                  onClick={() => {
                    setOpen(false);
                    if (tool.unavailable === undefined) tool.run();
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
