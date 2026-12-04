/**
 * The tool bar over the 3D view (docs/ux/guidelines.md, "Tools you can see"): the tools of the
 * moment as icons, grouped, each with its name and shortcut in a tooltip.
 */
import { Fragment } from "react";
import { type Command, shortcutLabel } from "../commands.tsx";
import { Icon, type IconName } from "../icons.tsx";

export interface Tool extends Command {
  readonly icon: IconName;
  readonly pressed?: boolean | undefined;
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
      aria-keyshortcuts={shortcutLabel(tool)}
      aria-pressed={tool.pressed}
      aria-disabled={off || undefined}
      aria-describedby={off ? tipId : undefined}
      onClick={() => !off && tool.run()}
    >
      <Icon name={tool.icon} />
      <span className="tool-tip" id={tipId} role="tooltip">
        <span>
          {tool.name} <kbd className="shortcut">{shortcutLabel(tool)}</kbd>
        </span>
        {off && <span className="tool-tip-note">{tool.unavailable}</span>}
      </span>
    </button>
  );
}
