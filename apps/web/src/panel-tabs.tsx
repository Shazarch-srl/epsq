/**
 * The panels' tabs (docs/ux/guidelines.md, "Panels"): Model, Changes, Inspector and
 * Assistant, each with its icon. In an open panel they are a switch in its heading, dragged to
 * reorder them or to the other panel; folded, the panel's rail keeps their icons in a column,
 * and a click opens the panel on that tab. A tab that changed out of sight carries a dot.
 */
import type { KeyboardEvent, MouseEvent } from "react";
import { isMenuKey, type MenuOpening, menuOpening } from "./ContextMenu.tsx";
import type { Tab } from "./docks.ts";
import type { HelpTopic } from "./help.tsx";
import { Icon, type IconName } from "./icons.tsx";

interface TabSpec {
  readonly name: string;
  readonly icon: IconName;
  /** What the tab holds, for its tooltip after its name. */
  readonly holds: string;
  readonly help: { readonly topic: HelpTopic; readonly name: string };
  /** True when the tab fills its panel and scrolls inside itself, as a chat does. */
  readonly fills?: true;
}

/** Each tab's name, icon and help. */
export const TAB_SPECS: Readonly<Record<Tab, TabSpec>> = {
  model: {
    name: "Model",
    icon: "layers",
    holds: "search, layers and features",
    help: { topic: "model", name: "the Model panel" },
  },
  "change-set": {
    name: "Changes",
    icon: "draft",
    holds: "the open change set: its changes, findings, sources and commit",
    help: { topic: "changes", name: "the change set" },
  },
  inspector: {
    name: "Inspector",
    icon: "info",
    holds: "what is selected, and the tool at work",
    help: { topic: "inspector", name: "the Inspector" },
  },
  assistant: {
    name: "Assistant",
    icon: "ask",
    holds: "a conversation with the language model",
    help: { topic: "ask", name: "the Assistant" },
    fills: true,
  },
};

/** What a panel's tabs need from it: which they are, which is in front, and their marks. */
export interface TabsProps {
  readonly label: string;
  readonly tabs: readonly Tab[];
  readonly front: Tab | undefined;
  /** Why a tab carries a dot, such as "New answer"; none for most. */
  readonly marks: Readonly<Partial<Record<Tab, string>>>;
  /** Opens the tab's menu: moving it to the other panel, putting the panels back. */
  readonly onMenu: (tab: Tab, opening: MenuOpening) => void;
}

/** Opens a tab's menu on a right click, Shift+F10 or the Menu key. */
function menuHandlers(tab: Tab, onMenu: TabsProps["onMenu"]) {
  return {
    onContextMenu: (e: MouseEvent<HTMLElement>) => {
      e.preventDefault();
      onMenu(tab, menuOpening(e));
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (!isMenuKey(e)) return;
      e.preventDefault();
      e.stopPropagation();
      onMenu(tab, menuOpening(e));
    },
  };
}

/**
 * The tabs as a switch in the open panel's heading: the arrow keys move between them, and
 * dragging one carries it along or to the other panel.
 */
export function PanelTabs(
  props: TabsProps & {
    readonly onSelect: (tab: Tab) => void;
    readonly onDrag: (tab: Tab | undefined) => void;
  },
) {
  const { tabs } = props;
  const move = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step === undefined || props.front === undefined) return;
    e.preventDefault();
    const at = tabs.indexOf(props.front);
    const next = tabs[(at + step + tabs.length) % tabs.length];
    if (next === undefined) return;
    props.onSelect(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  return (
    <div className="panel-tabs" role="tablist" aria-label={props.label} onKeyDown={move}>
      {tabs.map((id) => {
        const tab = TAB_SPECS[id];
        const selected = id === props.front;
        const mark = props.marks[id];
        return (
          <button
            key={id}
            type="button"
            role="tab"
            className="panel-tab"
            id={`tab-${id}`}
            data-tab={id}
            aria-selected={selected}
            aria-controls={`tabpanel-${id}`}
            aria-description={mark}
            tabIndex={selected ? 0 : -1}
            title={`${tab.name}: ${tab.holds}${mark === undefined ? "" : ` (${mark})`}`}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData("text/plain", tab.name);
              e.dataTransfer.effectAllowed = "move";
              props.onDrag(id);
            }}
            onDragEnd={() => props.onDrag(undefined)}
            onClick={() => props.onSelect(id)}
            {...menuHandlers(id, props.onMenu)}
          >
            <Icon name={tab.icon} size={16} />
            <span className="panel-tab-name">{tab.name}</span>
            {mark !== undefined && <span className="tab-mark" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

/** The tabs on the folded panel's rail: each opens the panel on its tab. */
export function RailTabs(props: TabsProps & { readonly onOpen: (tab: Tab) => void }) {
  return (
    <div className="rail-tabs">
      {props.tabs.map((id) => {
        const tab = TAB_SPECS[id];
        const mark = props.marks[id];
        return (
          <button
            key={id}
            type="button"
            className="rail-tab"
            data-tab={id}
            aria-current={id === props.front ? "true" : undefined}
            aria-label={`Open ${tab.name}`}
            aria-description={mark}
            title={`${tab.name}: ${tab.holds}${mark === undefined ? "" : ` (${mark})`}`}
            onClick={() => props.onOpen(id)}
            {...menuHandlers(id, props.onMenu)}
          >
            <Icon name={tab.icon} />
            {mark !== undefined && <span className="tab-mark" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}
