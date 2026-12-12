import type { FeatureSummary } from "@epsq/core";
import { classLabel } from "@epsq/schema";
import type { KeyboardEvent, MouseEvent } from "react";
import type { StoredFinding } from "./api-types.ts";
import type { Member } from "./Completeness.tsx";
import { isMenuKey, type MenuOpening, menuOpening } from "./ContextMenu.tsx";
import { ClassTile } from "./face.tsx";
import { FindingMark } from "./findings.tsx";

/** Opens a feature row's menu: the row, selected first unless it is, and where. */
export type OpenFeatureMenu = (feature: FeatureSummary, opening: MenuOpening) => void;

/** A right click or Shift+F10 on a row opens its menu; elsewhere the browser keeps its own. */
export const menuHandlers = (open: (opening: MenuOpening) => void) => ({
  onContextMenu: (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    open(menuOpening(event));
  },
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
    if (!isMenuKey(event)) return;
    event.preventDefault();
    open(menuOpening(event));
  },
});

/** A feature in a list: its name first, its identifier beside it, its class when asked. */
export function FeatureRow(props: {
  readonly feature: FeatureSummary;
  readonly current: boolean;
  readonly findings: readonly StoredFinding[];
  readonly onSelect: (id: number) => void;
  readonly onToggle: (feature: Member) => void;
  readonly onMenu: OpenFeatureMenu;
  readonly showClass?: boolean;
}) {
  const { feature } = props;
  const secondary = [
    props.showClass ? classLabel(feature.className) : undefined,
    feature.name === undefined ? undefined : feature.objectid,
  ].filter((part) => part !== undefined);
  return (
    <button
      type="button"
      className="tree-row feature-row"
      aria-current={props.current}
      title="Shift+click adds it to the selection or takes it out; right-click for its menu"
      aria-keyshortcuts="Shift+F10"
      onClick={(event) => (event.shiftKey ? props.onToggle(feature) : props.onSelect(feature.id))}
      {...menuHandlers((opening) => props.onMenu(feature, opening))}
    >
      {props.showClass && <ClassTile className={feature.className} size="sm" />}
      <span className="tree-label">{feature.name ?? feature.objectid}</span>
      {secondary.length > 0 && <span className="tree-secondary">{secondary.join(" · ")}</span>}
      <FindingMark findings={props.findings} />
    </button>
  );
}
