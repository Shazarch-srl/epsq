/**
 * The left panel's tabs (docs/ux/guidelines.md): Model, Changes and Assistant, each with
 * its icon. Open, the panel shows them as a switch in its heading; folded, its rail keeps the
 * icons in a column, and a click opens the panel on that tab.
 */
import type { KeyboardEvent } from "react";
import type { HelpTopic } from "./help.tsx";
import { Icon, type IconName } from "./icons.tsx";

export type LeftTab = "model" | "change-set" | "assistant";

interface TabSpec {
  readonly name: string;
  readonly icon: IconName;
  /** What the tab holds, for its tooltip after its name. */
  readonly holds: string;
  readonly help: { readonly topic: HelpTopic; readonly name: string };
}

/** Each tab's name, icon and help. */
export const LEFT_TABS: Readonly<Record<LeftTab, TabSpec>> = {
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
  assistant: {
    name: "Assistant",
    icon: "ask",
    holds: "ask about the model, or have a draft prepared",
    help: { topic: "ask", name: "the Assistant" },
  },
};
/** The tabs in the order they are shown. */
const ORDER: readonly LeftTab[] = ["model", "change-set", "assistant"];

/** The tabs as a switch in the open panel's heading; the arrow keys move between them. */
export function PanelTabs(props: {
  readonly selected: LeftTab;
  readonly onSelect: (tab: LeftTab) => void;
}) {
  const move = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const at = ORDER.indexOf(props.selected);
    const next = ORDER[(at + step + ORDER.length) % ORDER.length];
    if (next === undefined) return;
    props.onSelect(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  return (
    <div className="panel-tabs" role="tablist" aria-label="Left panel" onKeyDown={move}>
      {ORDER.map((id) => {
        const tab = LEFT_TABS[id];
        const selected = id === props.selected;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            className="panel-tab"
            id={`tab-${id}`}
            aria-selected={selected}
            aria-controls={`tabpanel-${id}`}
            tabIndex={selected ? 0 : -1}
            title={`${tab.name}: ${tab.holds}`}
            onClick={() => props.onSelect(id)}
          >
            <Icon name={tab.icon} size={16} />
            <span className="panel-tab-name">{tab.name}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The tabs on the folded panel's rail: each opens the panel on its tab. */
export function RailTabs(props: {
  readonly selected: LeftTab;
  readonly onOpen: (tab: LeftTab) => void;
}) {
  return (
    <div className="rail-tabs">
      {ORDER.map((id) => (
        <button
          key={id}
          type="button"
          className="rail-tab"
          aria-current={id === props.selected ? "true" : undefined}
          aria-label={`Open ${LEFT_TABS[id].name}`}
          title={`${LEFT_TABS[id].name}: ${LEFT_TABS[id].holds}`}
          onClick={() => props.onOpen(id)}
        >
          <Icon name={LEFT_TABS[id].icon} />
        </button>
      ))}
    </div>
  );
}
