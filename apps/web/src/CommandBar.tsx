/**
 * The command bar (⌘K / Ctrl+K, docs/ux/guidelines.md and docs/architecture/llm-tools.md):
 * find any command by name and run it, go to a feature by name or identifier, or ask EPSq
 * in words (`ask.tsx`).
 */
import type { FeatureSummary } from "@epsq/core";
import { classLabel } from "@epsq/schema";
import { useEffect, useRef, useState } from "react";
import { useBeginActivity } from "./activity.tsx";
import { get, useResource } from "./api.ts";
import { Ask } from "./ask.tsx";
import type { Member } from "./Completeness.tsx";
import { type Command, matching, shortcutLabel, useAllCommands } from "./commands.tsx";
import { SETTINGS_URL } from "./desktop-types.ts";
import { useEditing } from "./editing.tsx";
import { Icon } from "./icons.tsx";

interface Availability {
  readonly available: boolean;
  /** Why the model that is set up cannot be used. */
  readonly reason?: string;
  readonly provider?: string;
  readonly model?: string;
}

/** Features offered at most; the model panel's search lists more. */
const FEATURES = 5;

/** Opens on ⌘K / Ctrl+K anywhere, and from the shortcut hint in the bar. */
export function useCommandBar(): { readonly open: boolean; setOpen(open: boolean): void } {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return { open, setOpen };
}

export function CommandBar(props: {
  /** What is selected, which a question to EPSq may be about. */
  readonly selection: readonly Member[];
  readonly onSelect: (members: readonly Member[]) => void;
  readonly onClose: () => void;
}) {
  const begin = useBeginActivity();
  const editing = useEditing();
  const availability = useResource<Availability>("/assistant", "Checking assistant availability");
  const all = useAllCommands();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (dialog.current?.open === false) dialog.current.showModal();
  }, []);

  // Features whose name or identifier holds the query, a moment after typing stops.
  const [found, setFound] = useState<readonly FeatureSummary[]>([]);
  const [unsearched, setUnsearched] = useState<string>();
  useEffect(() => {
    const words = query.trim();
    setUnsearched(undefined);
    if (words.length < 2) {
      setFound([]);
      return;
    }
    const request = new AbortController();
    let end: (() => void) | undefined;
    const timer = setTimeout(async () => {
      end = begin("Searching for features");
      const read = await get<FeatureSummary[]>(
        `/features?search=${encodeURIComponent(words)}&limit=${FEATURES}`,
        request.signal,
      );
      end();
      if (request.signal.aborted) return;
      setFound(read.ok ? read.data : []);
      if (!read.ok) setUnsearched(`Could not search the features: ${read.message}`);
    }, 200);
    return () => {
      request.abort();
      end?.();
      clearTimeout(timer);
    };
  }, [begin, query]);
  const goTo = found.map(
    (f): Command => ({
      // Names repeat (two buildings of one embassy); the identifier tells them apart.
      name: `Go to ${f.name ?? f.objectid} · ${classLabel(f.className)}${f.name === undefined ? "" : ` · ${f.objectid}`}`,
      run: () => goToFeature(f.objectid),
    }),
  );

  const ready = availability?.status === "ok" && availability.data.available;
  const ask: Command = {
    name: query.trim() === "" ? "Ask EPSq…" : `Ask EPSq: “${query.trim()}”`,
    run: () => setAsking(true),
    unavailable:
      editing.readOnly !== undefined
        ? `Read-only: ${editing.readOnly}`
        : availability?.status !== "ok"
          ? "Checking for a language model…"
          : !ready
            ? (availability.data.reason ?? "No language model is set up")
            : undefined,
  };
  // In EPSq Desktop the model is a setting away; a browser on the development server has none.
  const setUp: Command[] =
    editing.readOnly === undefined &&
    availability?.status === "ok" &&
    !ready &&
    window.location.protocol === "epsq:"
      ? [
          {
            name: "Set up a language model…",
            run: () => void window.open(SETTINGS_URL, "_blank", "noreferrer"),
          },
        ]
      : [];
  // Asking comes first while nothing is typed, so it is seen; then after what matches.
  const matches =
    query.trim() === ""
      ? [...setUp, ask, ...matching(all(), query)]
      : [...matching(all(), query), ...goTo, ...setUp, ask];
  const current = Math.min(active, matches.length - 1);
  useEffect(() => {
    document.getElementById(`command-${current}`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  function run(command: Command | undefined) {
    if (command === undefined || command.unavailable !== undefined) return;
    if (command === ask) return command.run();
    close();
    command.run();
  }

  const close = () => dialog.current?.close();

  return (
    <dialog
      ref={dialog}
      className="help-dialog command-bar"
      aria-label={asking ? "Ask EPSq" : "Commands"}
      onClose={props.onClose}
    >
      {!asking ? (
        <form
          className="command-find"
          onSubmit={(e) => {
            e.preventDefault();
            run(matches[current]);
          }}
        >
          <input
            className="input"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-list"
            aria-activedescendant={`command-${current}`}
            aria-label="Find a command or a feature, or ask EPSq"
            placeholder="Find a command or a feature, or type a question…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
              if (step === undefined) return;
              e.preventDefault();
              setActive((current + step + matches.length) % matches.length);
            }}
            autoFocus
          />
          <div id="command-list" className="command-list" role="listbox" aria-label="Commands">
            {matches.map((c, i) => (
              // Keys reach the options through the input (aria-activedescendant).
              // biome-ignore lint/a11y/useKeyWithClickEvents: Enter in the input runs the option.
              <div
                key={c.name}
                tabIndex={-1}
                id={`command-${i}`}
                role="option"
                aria-selected={i === current}
                aria-disabled={c.unavailable !== undefined || undefined}
                className="command-option"
                onPointerMove={() => i !== current && setActive(i)}
                onClick={() => run(c)}
              >
                <span className={c === ask ? "command-ask" : undefined}>
                  {c === ask && <Icon name="ask" size={16} />}
                  {c.name}
                  {c.unavailable !== undefined && (
                    <span className="muted command-why"> · {c.unavailable}</span>
                  )}
                </span>
                {shortcutLabel(c) !== undefined && (
                  <kbd className="shortcut">{shortcutLabel(c)}</kbd>
                )}
              </div>
            ))}
          </div>
          {unsearched !== undefined && (
            <p className="import-problem" role="alert">
              {unsearched}
            </p>
          )}
          <p className="muted command-hint">
            <kbd>↑</kbd> <kbd>↓</kbd> to choose, <kbd>Enter</kbd> to run, <kbd>Esc</kbd> to close
          </p>
        </form>
      ) : (
        <Ask
          question={query.trim()}
          model={
            availability?.status === "ok"
              ? `${availability.data.provider ?? ""} ${availability.data.model ?? ""}`
              : ""
          }
          selection={props.selection}
          onSelect={(members) => {
            close();
            props.onSelect(members);
          }}
          onGoTo={(objectid) => {
            close();
            goToFeature(objectid);
          }}
          onOpenDraft={(id) => {
            editing.openChangeSet(id);
            close();
          }}
          onBack={() => setAsking(false)}
        />
      )}
    </dialog>
  );
}

/** Go to a feature through the address, which selects it as a shared link does. */
function goToFeature(objectid: string) {
  window.location.hash = `feature=${encodeURIComponent(objectid)}`;
}
