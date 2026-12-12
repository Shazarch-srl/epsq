/**
 * The command bar (⌘K / Ctrl+K, docs/ux/guidelines.md and docs/architecture/llm-tools.md):
 * find any command by name and run it, go to a feature by name or identifier, or ask EPSq
 * in words. A configured model answers,
 * using the same tools as MCP clients; any change it prepares is a draft change set you open,
 * review and commit yourself (ADR-0007).
 */
import type { FeatureSummary } from "@epsq/core";
import { classLabel } from "@epsq/schema";
import { useEffect, useRef, useState } from "react";
import { useBeginActivity, usePendingActivity } from "./activity.tsx";
import { get, send, useResource } from "./api.ts";
import { type Command, matching, shortcutLabel, useAllCommands } from "./commands.tsx";
import { SETTINGS_URL } from "./desktop-types.ts";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";

interface Availability {
  readonly available: boolean;
  /** Why the model that is set up cannot be used. */
  readonly reason?: string;
  readonly provider?: string;
  readonly model?: string;
}

interface Step {
  readonly tool: string;
  readonly ok: boolean;
  readonly error?: string;
  readonly changeSet?: string;
}

/** Features offered at most; the model panel's search lists more. */
const FEATURES = 5;

/** What one can ask, offered before the first question; the first asks EPSq itself. */
const EXAMPLES = [
  "What can you do?",
  "Which buildings have no roof type?",
  "Which building parts enclose more than 10,000 m³?",
  "Explain the history of the selected feature",
];

const TOOL_WORDS: Readonly<Record<string, string>> = {
  find: "Looked for features",
  explain: "Read a feature or class",
  propose: "Prepared a draft change set",
  map_import: "Prepared an import",
};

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

export function CommandBar(props: { readonly onClose: () => void }) {
  const begin = useBeginActivity();
  const editing = useEditing();
  const availability = useResource<Availability>("/assistant", "Checking assistant availability");
  const all = useAllCommands();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  usePendingActivity("Waiting for the assistant", busy);
  const [answer, setAnswer] = useState<{
    reply?: string;
    error?: string;
    steps: readonly Step[];
  }>();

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
  // Going to a feature goes through the address, which selects it like a shared link.
  const goTo = found.map(
    (f): Command => ({
      // Names repeat (two buildings of one embassy); the identifier tells them apart.
      name: `Go to ${f.name ?? f.objectid} · ${classLabel(f.className)}${f.name === undefined ? "" : ` · ${f.objectid}`}`,
      run: () => {
        window.location.hash = `feature=${encodeURIComponent(f.objectid)}`;
      },
    }),
  );

  const ready = availability?.status === "ok" && availability.data.available;
  const drafts = [
    ...new Set(
      (answer?.steps ?? []).flatMap((s) => (s.changeSet === undefined ? [] : [s.changeSet])),
    ),
  ];
  const ask: Command = {
    name: query.trim() === "" ? "Ask EPSq…" : `Ask EPSq: “${query.trim()}”`,
    run: () => {
      setAsking(true);
      if (query.trim() !== "") void askModel(query);
    },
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
    dialog.current?.close();
    command.run();
  }

  const asked = useRef<AbortController>(undefined);
  useEffect(() => () => asked.current?.abort(), []);
  async function askModel(instruction: string) {
    asked.current?.abort();
    const controller = new AbortController();
    asked.current = controller;
    setBusy(true);
    setAnswer(undefined);
    const sent = await send<{ reply: string; steps: Step[] }>(
      "POST",
      "/assistant",
      { instruction },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    setBusy(false);
    setAnswer(sent.ok ? sent.data : { error: sent.message, steps: [] });
  }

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
                <span>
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
        <AskPanel
          query={query}
          busy={busy}
          model={
            availability?.status === "ok"
              ? `${availability.data.provider ?? ""} ${availability.data.model ?? ""}`
              : ""
          }
          answered={answer !== undefined}
          onQuery={setQuery}
          onAsk={(question) => {
            setQuery(question);
            void askModel(question);
          }}
          onStop={() => {
            asked.current?.abort();
            setBusy(false);
            setAnswer({
              error:
                "Stopped waiting. A draft it was preparing may still appear among the change sets.",
              steps: [],
            });
          }}
          onBack={() => {
            setAsking(false);
            setAnswer(undefined);
          }}
        />
      )}

      {answer !== undefined && (
        <section className="command-answer" aria-live="polite">
          {answer.error !== undefined && (
            <p className="import-problem" role="alert">
              {answer.error}
            </p>
          )}
          {answer.reply !== undefined && <p className="command-reply">{answer.reply}</p>}
          {answer.steps.length > 0 && (
            <ul className="command-steps muted">
              {answer.steps.map((s, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: steps never reorder.
                <li key={i}>
                  {TOOL_WORDS[s.tool] ?? s.tool}
                  {!s.ok && ` · failed: ${s.error ?? "no reason given"}`}
                </li>
              ))}
            </ul>
          )}
          {drafts.map((id) => (
            <button
              key={id}
              type="button"
              className="button primary"
              onClick={() => {
                editing.openChangeSet(id);
                dialog.current?.close();
              }}
            >
              Open the draft to review it
            </button>
          ))}
        </section>
      )}
    </dialog>
  );
}

function AskPanel(props: {
  readonly query: string;
  readonly busy: boolean;
  readonly answered: boolean;
  readonly model: string;
  readonly onQuery: (query: string) => void;
  readonly onAsk: (question: string) => void;
  readonly onStop: () => void;
  readonly onBack: () => void;
}) {
  // Seconds since the question went, so a long answer is seen to be under way.
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    setSeconds(0);
    if (!props.busy) return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [props.busy]);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        props.onAsk(props.query);
      }}
    >
      <label htmlFor="command-input" className="muted">
        Ask a question about the model, or say what to prepare. Changes come back as a draft{" "}
        <Term topic="change-set">change set</Term> for you to review.
      </label>
      <div className="command-row">
        <input
          id="command-input"
          className="input"
          value={props.query}
          onChange={(e) => props.onQuery(e.target.value)}
          placeholder="e.g. Which buildings have no roof type?"
          required
          // biome-ignore lint/a11y/noAutofocus: the person chose to ask; the question goes here.
          autoFocus
        />
        {props.busy ? (
          <button type="button" className="button" onClick={props.onStop}>
            Stop
          </button>
        ) : (
          <button type="submit" className="button primary">
            Ask
          </button>
        )}
        <button type="button" className="button" onClick={props.onBack}>
          Commands
        </button>
      </div>
      {props.busy && (
        <div className="ask-progress" role="status">
          <div className="progress-bar" aria-hidden="true" />
          <span className="muted">
            Working for {seconds} s: it looks features up and reads them, and may prepare a draft.
            Answers take up to a minute.
          </span>
        </div>
      )}
      {!props.busy && !props.answered && (
        <div className="ask-examples">
          <span className="muted">For example</span>
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              className="link-button"
              onClick={() => props.onAsk(example)}
            >
              {example}
            </button>
          ))}
        </div>
      )}
      <p className="muted">Answered by {props.model}. It never commits.</p>
    </form>
  );
}
