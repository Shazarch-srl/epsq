import { label } from "@gromatica/schema";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { shortcutLabel, useAllCommands, usePublishCommands } from "./commands.tsx";

/**
 * Help for people who do not know CityGML (docs/ux/guidelines.md, "For people new to
 * CityGML"): the few words Gromatica uses, explained where they first appear and in one dialog.
 */
const TOPICS = [
  {
    id: "feature",
    term: "Feature",
    text: "One thing in the city model: a building, a part of a building, a bridge, a tree. Its object ID stays the same across versions.",
  },
  {
    id: "change-set",
    term: "Change set",
    text: "A group of edits made for one reason, such as “Update roofs from the 2026 survey”. Nothing in the model changes until the change set is validated and committed.",
  },
  {
    id: "source",
    term: "Source",
    text: "Where the information behind an edit comes from: a survey, a dataset, an import or your own observation. Every commit needs at least one, so each value can be traced back.",
  },
  {
    id: "finding",
    term: "Finding",
    text: "Something the checks noticed. Errors block a commit; warnings and notes do not. Some findings can be waived, with a reason.",
  },
  {
    id: "version",
    term: "Version",
    text: "Committing never overwrites a feature: it writes a new version and keeps the earlier one, with who changed it, when and why.",
  },
  {
    id: "lod",
    term: "Level of detail (LoD)",
    text: "How detailed a geometry is: LoD 0 is a footprint, LoD 1 a block, LoD 2 adds roof shapes, LoD 3 adds openings such as windows and doors.",
  },
  {
    id: "codelist",
    term: "Code list",
    text: "The allowed values of a property, such as building functions. Gromatica shows a code's meaning next to the code.",
  },
  {
    id: "citygml",
    term: "CityGML",
    text: "The OGC standard (version 3.0) for 3D city models that Gromatica works with underneath. You do not need to know it; names such as bldg:Building appear only if you ask for them.",
  },
] as const;

export type HelpTopic = (typeof TOPICS)[number]["id"];

interface Help {
  /** Open the help, at a topic when given. */
  readonly open: (topic?: HelpTopic) => void;
  /** Show CityGML names (`bldg:roofType`) next to plain labels. Off until asked for. */
  readonly showNames: boolean;
  readonly setShowNames: (show: boolean) => void;
  /** The first-run welcome has been read. */
  readonly welcomed: boolean;
  readonly setWelcomed: () => void;
}

const HelpContext = createContext<Help | undefined>(undefined);

const NAMES_KEY = "gromatica.showCityGmlNames";
const WELCOMED_KEY = "gromatica.welcomed";

export function HelpProvider(props: { readonly children: ReactNode }) {
  const [topic, setTopic] = useState<HelpTopic | "top">();
  const [showNames, setShowNamesState] = useState(() => localStorage.getItem(NAMES_KEY) === "1");
  const [welcomed, setWelcomedState] = useState(() => localStorage.getItem(WELCOMED_KEY) === "1");

  const help: Help = {
    open: (next) => setTopic(next ?? "top"),
    showNames,
    setShowNames: (show) => {
      localStorage.setItem(NAMES_KEY, show ? "1" : "0");
      setShowNamesState(show);
    },
    welcomed,
    setWelcomed: () => {
      localStorage.setItem(WELCOMED_KEY, "1");
      setWelcomedState(true);
    },
  };

  usePublishCommands("help", [
    { name: "Help", run: () => help.open() },
    {
      name: showNames ? "Hide CityGML names" : "Show CityGML names",
      run: () => help.setShowNames(!showNames),
    },
  ]);

  return (
    <HelpContext.Provider value={help}>
      {props.children}
      {topic !== undefined && <HelpDialog topic={topic} onClose={() => setTopic(undefined)} />}
    </HelpContext.Provider>
  );
}

export function useHelp(): Help {
  const help = useContext(HelpContext);
  if (help === undefined) throw new Error("useHelp needs a HelpProvider");
  return help;
}

function HelpDialog(props: { readonly topic: HelpTopic | "top"; readonly onClose: () => void }) {
  const help = useHelp();
  const dialog = useRef<HTMLDialogElement>(null);
  const { topic } = props;

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    if (!element.open) element.showModal();
    const target = topic === "top" ? null : element.querySelector<HTMLElement>(`#help-${topic}`);
    target?.scrollIntoView({ block: "center" });
    target?.focus();
  }, [topic]);

  return (
    <dialog
      ref={dialog}
      className="help-dialog"
      aria-labelledby="help-title"
      onClose={props.onClose}
    >
      <header className="help-header">
        <h2 id="help-title">Help</h2>
        <button type="button" className="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </header>

      <section aria-labelledby="help-start">
        <h3 id="help-start">Getting started</h3>
        <GettingStarted />
      </section>

      <section aria-labelledby="help-words">
        <h3 id="help-words">Words used in Gromatica</h3>
        <dl className="help-terms">
          {TOPICS.map((t) => (
            <div
              key={t.id}
              id={`help-${t.id}`}
              tabIndex={-1}
              className={t.id === topic ? "help-term current" : "help-term"}
            >
              <dt>{t.term}</dt>
              <dd>{t.text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="help-keys">
        <h3 id="help-keys">Keys</h3>
        <Keys />
      </section>

      <section aria-labelledby="help-display">
        <h3 id="help-display">Display</h3>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={help.showNames}
            onChange={(e) => help.setShowNames(e.target.checked)}
          />
          Show CityGML names next to labels, e.g. <code>bldg:roofType</code> beside “Roof type”
        </label>
      </section>
    </dialog>
  );
}

/** The shortcut sheet: every command that has a key, as the UI offers it right now. */
function Keys() {
  const all = useAllCommands();
  const keyed = all().filter((c) => shortcutLabel(c) !== undefined);
  return (
    <dl className="help-keys">
      <div>
        <dt>
          <kbd>⌘K</kbd> / <kbd>Ctrl+K</kbd>
        </dt>
        <dd>Find any command, or ask Gromatica</dd>
      </div>
      {keyed.map((c) => (
        <div key={c.name}>
          <dt>
            <kbd>{shortcutLabel(c)}</kbd>
          </dt>
          <dd>{c.name}</dd>
        </div>
      ))}
    </dl>
  );
}

function GettingStarted() {
  return (
    <ol className="steps">
      <li>
        <strong>Find a feature.</strong> Pick it in the model tree on the left, or click it in the
        3D view.
      </li>
      <li>
        <strong>Read it.</strong> The inspector on the right shows its properties; click a
        property's name to see where its value comes from.
      </li>
      <li>
        <strong>Change it.</strong> Start a change set and say why, edit values, add a source, then
        validate and commit. The earlier version is kept.
      </li>
    </ol>
  );
}

/** A CityGML name beside its plain label, when the person asked to see them. */
export function CityGmlName(props: { readonly name: string; readonly className?: string }) {
  const help = useHelp();
  if (!help.showNames) return null;
  return <code className={props.className ?? "property-name"}>{props.name}</code>;
}

/** Text for a property in a list of choices: the label, and the CityGML name if shown. */
export function useOptionLabel(): (name: string) => string {
  const { showNames } = useHelp();
  return (name) => (showNames ? `${label(name)} · ${name}` : label(name));
}

/** Tooltip for a plain label: what it means, and the CityGML name behind it. */
export const nameHint = (name: string, description: string | undefined) =>
  description === undefined ? name : `${description} (${name})`;

/** A Gromatica word explained in place: opens the help at its entry. */
export function Term(props: { readonly topic: HelpTopic; readonly children: ReactNode }) {
  const help = useHelp();
  return (
    <button
      type="button"
      className="term"
      title={`What does “${String(props.children)}” mean?`}
      onClick={() => help.open(props.topic)}
    >
      {props.children}
    </button>
  );
}

/** First run: what Gromatica is and the next step. Afterwards a one-line hint. */
export function Welcome() {
  const help = useHelp();
  if (help.welcomed) {
    return (
      <p className="viewport-overlay viewport-empty">
        Select a feature in the model tree to see it and its surroundings in 3D.
      </p>
    );
  }
  return (
    <section className="viewport-overlay welcome" aria-labelledby="welcome-title">
      <h2 id="welcome-title">Welcome to Gromatica</h2>
      <p>
        Gromatica edits the 3D city model in this database. Every change is kept as a new{" "}
        <Term topic="version">version</Term>, with who made it, why, and from which{" "}
        <Term topic="source">source</Term>.
      </p>
      <GettingStarted />
      <div className="welcome-actions">
        <button type="button" className="button primary" onClick={help.setWelcomed}>
          Got it
        </button>
        <button type="button" className="button" onClick={() => help.open()}>
          Learn the words
        </button>
      </div>
    </section>
  );
}
