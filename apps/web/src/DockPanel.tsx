/**
 * One dock beside the 3D view (docs/ux/guidelines.md, "Panels"): its tabs in the heading with
 * the help of the tab in front and the fold button, or their icons on its rail when folded;
 * its edge resizes it. Every tab it holds stays mounted, the ones behind hidden, so a tab
 * brought back finds its scroll and its open sections where they were. A tab dragged from
 * either dock drops on a tab, before it, or anywhere else in the dock, last.
 */
import { type DragEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ContextMenu, type MenuOpening } from "./ContextMenu.tsx";
import { isTab, type Side, type Tab } from "./docks.ts";
import { PanelHelp } from "./help.tsx";
import { Icon } from "./icons.tsx";
import { DOCK_NAMES, FoldButton, type Layout, Splitter } from "./layout.tsx";
import { PanelTabs, RailTabs, TAB_SPECS } from "./panel-tabs.tsx";

/** The dock on `side` with the tabs it holds; nothing without tabs, but a drop zone in a drag. */
export function DockPanel(props: {
  readonly side: Side;
  readonly layout: Layout;
  /** Every tab's content; the dock shows those it holds. */
  readonly panes: Readonly<Record<Tab, ReactNode>>;
  /** Why a tab carries a dot, such as "New answer". */
  readonly marks: Readonly<Partial<Record<Tab, string>>>;
}) {
  const { side, layout } = props;
  const dock = layout.docks[side];
  const [menu, setMenu] = useState<{ readonly tab: Tab; readonly opening: MenuOpening }>();
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const label = side === "left" ? "Left panel" : "Right panel";
  const dropping = {
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (layout.dragging === undefined) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      const tab = layout.dragging;
      if (tab === undefined) return;
      e.preventDefault();
      const on = (e.target as Element).closest<HTMLElement>("[data-tab]")?.dataset.tab;
      layout.move({ tab, to: side, before: isTab(on) ? on : undefined });
      layout.drag(undefined);
    },
  };

  if (dock.tabs.length === 0) {
    return layout.dragging === undefined ? null : (
      <div
        className={`panel dock dock-${side} dock-empty`}
        title={`Drop to move ${TAB_SPECS[layout.dragging].name} to ${DOCK_NAMES[side]}`}
        {...dropping}
      >
        <Icon name={side === "left" ? "fold-left" : "fold-right"} />
      </div>
    );
  }
  const tabs = {
    label,
    tabs: dock.tabs,
    front: dock.front,
    marks: props.marks,
    onMenu: (tab: Tab, opening: MenuOpening) => setMenu({ tab, opening }),
  };
  const help = dock.front === undefined ? undefined : TAB_SPECS[dock.front].help;
  return (
    <aside
      className={`panel dock dock-${side}${dock.open ? "" : " folded"}`}
      aria-label={label}
      {...dropping}
    >
      {dock.open && (
        <Splitter side={side} width={dock.width} onResize={(w) => layout.resize(side, w)} />
      )}
      <div className="panel-heading">
        {dock.open && <PanelTabs {...tabs} onSelect={layout.show} onDrag={layout.drag} />}
        {dock.open && help !== undefined && <PanelHelp {...help} />}
        <FoldButton side={side} open={dock.open} onToggle={() => layout.toggle(side)} />
      </div>
      {!dock.open && <RailTabs {...tabs} onOpen={layout.show} />}
      {dock.open &&
        dock.tabs.map((tab) => (
          <div
            key={tab}
            role="tabpanel"
            id={`tabpanel-${tab}`}
            aria-labelledby={`tab-${tab}`}
            className={`dock-body tab-${tab}${TAB_SPECS[tab].fills ? " fills" : ""}`}
            hidden={tab !== dock.front}
          >
            {props.panes[tab]}
          </div>
        ))}
      {menu !== undefined && (
        <ContextMenu
          heading={{ title: TAB_SPECS[menu.tab].name, detail: "Tab" }}
          groups={[layout.tabCommands(menu.tab)]}
          opening={menu.opening}
          onClose={closeMenu}
        />
      )}
    </aside>
  );
}

/**
 * Whether `signal` changed while out of sight: true from such a change until the tab is seen,
 * so its tab can carry a dot.
 */
export function useUnseen(signal: unknown, seen: boolean): boolean {
  const [unseen, setUnseen] = useState(false);
  const last = useRef(signal);
  useEffect(() => {
    if (seen) setUnseen(false);
    else if (signal !== last.current) setUnseen(true);
    last.current = signal;
  }, [signal, seen]);
  return unseen && !seen;
}
