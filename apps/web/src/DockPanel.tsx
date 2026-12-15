/**
 * One dock beside the 3D view (docs/ux/guidelines.md, "Panels"): its columns side by side,
 * each with its tabs in the heading, the help of the tab in front and an edge that resizes it;
 * the column at the window's edge holds the button that folds the whole dock to a rail of all
 * its tabs' icons. Every tab a column holds stays mounted, the ones behind hidden, so a tab
 * brought back finds its scroll and its open sections where they were.
 *
 * A dragged tab goes where the column under the pointer says: onto its tabs, into it before
 * the tab it is on; near its left or right edge, into a new column on that side; elsewhere,
 * into it last. The column shows where before the tab is let go.
 */
import {
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { ContextMenu, type MenuOpening } from "./ContextMenu.tsx";
import { type Column, isTab, type Placement, type Side, type Tab } from "./docks.ts";
import { PanelHelp } from "./help.tsx";
import { Icon } from "./icons.tsx";
import { DOCK_NAMES, FoldButton, type Layout, Splitter } from "./layout.tsx";
import { PanelTabs, RailTabs, TAB_SPECS, type TabsProps } from "./panel-tabs.tsx";

/** How near a column's edge, as a share of its width, a drop opens a new column there. */
const EDGE = 0.3;

/** What a dock and its columns share. */
interface DockProps {
  readonly side: Side;
  readonly layout: Layout;
  /** Every tab's content; a column shows those it holds. */
  readonly panes: Readonly<Record<Tab, ReactNode>>;
  /** Why a tab carries a dot, such as "New answer". */
  readonly marks: Readonly<Partial<Record<Tab, string>>>;
}

/** The dock on `side` as drawn; nothing without columns, but a drop zone in a drag. */
export function DockPanel(props: DockProps) {
  const { side, layout } = props;
  const dock = layout.shown[side];
  const [menu, setMenu] = useState<{ readonly tab: Tab; readonly opening: MenuOpening }>();
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const label = side === "left" ? "Left panel" : "Right panel";
  const tabs = (column: Column): TabsProps => ({
    label: `${label}: the ${TAB_SPECS[column.front].name} column`,
    tabs: column.tabs,
    front: column.front,
    marks: props.marks,
    onMenu: (tab, opening) => setMenu({ tab, opening }),
  });
  /** Dropping anywhere here puts the tab in the column next to the 3D view, or a new one. */
  const toSide = dropTarget(layout, () => ({ side }));
  const aimed = (place: Placement | undefined) =>
    place !== undefined && "side" in place && place.side === side ? " drop-into" : "";

  const menuView = menu !== undefined && (
    <ContextMenu
      heading={{ title: TAB_SPECS[menu.tab].name, detail: "Tab" }}
      groups={[layout.tabCommands(menu.tab)]}
      opening={menu.opening}
      onClose={closeMenu}
    />
  );
  if (dock.columns.length === 0) {
    return layout.dragging === undefined ? null : (
      <div
        className={`dock dock-${side} dock-empty${aimed(layout.hint)}`}
        title={`Drop to move ${TAB_SPECS[layout.dragging].name} to ${DOCK_NAMES[side]}`}
        {...toSide}
      >
        <Icon name={side === "left" ? "fold-left" : "fold-right"} />
      </div>
    );
  }
  if (!dock.open) {
    return (
      <aside
        className={`dock dock-${side} panel folded dock-rail${aimed(layout.hint)}`}
        aria-label={label}
        {...toSide}
      >
        <div className="panel-heading">
          <FoldButton side={side} open={false} onToggle={() => layout.toggle(side)} />
        </div>
        {dock.columns.map((column) => (
          <RailTabs key={keyOf(column)} {...tabs(column)} onOpen={layout.show} />
        ))}
        {menuView}
      </aside>
    );
  }
  const outer = side === "left" ? 0 : dock.columns.length - 1;
  return (
    <aside className={`dock dock-${side}`} aria-label={label}>
      {dock.columns.map((column, index) => (
        <DockColumn
          key={keyOf(column)}
          {...props}
          column={column}
          tabs={tabs(column)}
          folds={index === outer}
        />
      ))}
      {menuView}
    </aside>
  );
}

/** One column: its tabs, the help of the one in front, its edge, and the tabs' content. */
function DockColumn(
  props: DockProps & {
    readonly column: Column;
    readonly tabs: TabsProps;
    /** True for the column at the window's edge, which holds the dock's fold button. */
    readonly folds: boolean;
  },
) {
  const { side, layout, column } = props;
  const name = TAB_SPECS[column.front].name;
  const hint = layout.hint;
  const where =
    hint === undefined
      ? undefined
      : "into" in hint && column.tabs.includes(hint.into)
        ? "into"
        : "beside" in hint && column.tabs.includes(hint.beside)
          ? hint.edge
          : undefined;
  const target = dropTarget(layout, (e, tab) => placementIn(column, tab, e));
  return (
    <section
      className={`panel dock-column${where === undefined ? "" : ` drop-${where}`}`}
      style={{ "--column-width": `${column.width}px` } as CSSProperties}
      aria-label={`${name} column`}
      {...target}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) layout.aim(undefined);
      }}
    >
      <Splitter
        side={side}
        name={`the ${name} column`}
        width={column.width}
        onResize={(width) => layout.resize(column.front, width)}
      />
      <div className="panel-heading">
        <PanelTabs {...props.tabs} onSelect={layout.show} onDrag={layout.drag} />
        <PanelHelp {...TAB_SPECS[column.front].help} />
        {props.folds && <FoldButton side={side} open onToggle={() => layout.toggle(side)} />}
      </div>
      {column.tabs.map((tab) => (
        <div
          key={tab}
          role="tabpanel"
          id={`tabpanel-${tab}`}
          aria-labelledby={`tab-${tab}`}
          className={`dock-body tab-${tab}${TAB_SPECS[tab].fills ? " fills" : ""}`}
          hidden={tab !== column.front}
        >
          {props.panes[tab]}
        </div>
      ))}
    </section>
  );
}

/**
 * The drag handlers of a place tabs can be dropped on: while a tab is dragged over it, `aimAt`
 * says where the tab would go, which the docks show; letting go there moves it.
 */
function dropTarget(
  layout: Layout,
  aimAt: (e: DragEvent<HTMLElement>, tab: Tab) => Placement | undefined,
) {
  return {
    onDragOver: (e: DragEvent<HTMLElement>) => {
      const tab = layout.dragging;
      if (tab === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      const place = aimAt(e, tab);
      if (JSON.stringify(place) !== JSON.stringify(layout.hint)) layout.aim(place);
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      const tab = layout.dragging;
      if (tab === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      const place = aimAt(e, tab);
      if (place !== undefined) layout.move({ tab, to: place });
      layout.drag(undefined);
    },
  };
}

/** Where `tab`, dragged over `column` at the pointer, would go; nowhere over its own lone column. */
function placementIn(column: Column, tab: Tab, e: DragEvent<HTMLElement>): Placement | undefined {
  if (column.tabs.length === 1 && column.front === tab) return undefined;
  const target = e.target as Element;
  if (target.closest(".panel-heading") !== null) {
    const on = target.closest<HTMLElement>("[data-tab]")?.dataset.tab;
    return { into: column.front, before: isTab(on) ? on : undefined };
  }
  const box = e.currentTarget.getBoundingClientRect();
  const at = (e.clientX - box.left) / box.width;
  if (at < EDGE) return { beside: column.front, edge: "before" };
  if (at > 1 - EDGE) return { beside: column.front, edge: "after" };
  return { into: column.front };
}

/** A column's key, kept while its tabs are reordered, so their content stays mounted. */
const keyOf = (column: Column) => [...column.tabs].sort().join();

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
