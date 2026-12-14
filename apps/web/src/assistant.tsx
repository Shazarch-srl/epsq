/**
 * The Assistant tab (docs/architecture/llm-tools.md, docs/ux/guidelines.md): a conversation
 * with the language model the person set up, which sees the selection and the open draft and
 * uses the same tools as MCP clients. Its steps appear as they are taken; the conversation is
 * kept in the browser, so it is there on the next visit. Changes come back as draft change
 * sets the person reviews and commits (ADR-0007).
 */
import { classLabel } from "@epsq/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { sendForLines, useResource } from "./api.ts";
import { type Answer, AnswerView, type Step } from "./ask.tsx";
import type { Member } from "./Completeness.tsx";
import { SETTINGS_URL } from "./desktop-types.ts";
import { useEditing } from "./editing.tsx";
import { PanelHelp, Term } from "./help.tsx";
import { Icon } from "./icons.tsx";

/** One question, the objectids selected when it was asked, and its answer so far. */
interface Exchange {
  readonly question: string;
  readonly selected: readonly string[];
  readonly answer: Answer;
}

/** What goes with a question: the selection and the draft open in the editor. */
export interface AskContext {
  readonly selection: readonly Member[];
  readonly changeSet: string | undefined;
}

/** The conversation, kept in one place so it lives on while other tabs are shown. */
export interface Conversation {
  readonly exchanges: readonly Exchange[];
  readonly busy: boolean;
  /** False when the browser would not store it, so it will not be there next time. */
  readonly saved: boolean;
  ask(question: string, context: AskContext): void;
  stop(): void;
  clear(): void;
}

/** One line of the server's stream. */
type Event = { readonly step: Step } | { readonly reply: string } | { readonly error: string };

const KEY = "epsq.assistant";
/** Exchanges kept and sent with a question, as many as the server reads. */
const KEPT = 20;
/** Selected objectids kept with a question, for its reply's links. */
const SELECTED_KEPT = 100;

/** The conversation, restored from the browser and saved there once each answer is in. */
export function useConversation(): Conversation {
  const [exchanges, setExchanges] = useState<readonly Exchange[]>(restore);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(true);
  usePendingActivity("Waiting for the assistant", busy);
  const asked = useRef<AbortController>(undefined);
  useEffect(() => () => asked.current?.abort(), []);
  useEffect(() => {
    if (!busy) setSaved(store(exchanges));
  }, [busy, exchanges]);

  const answering = useCallback((change: (answer: Answer) => Answer) => {
    setExchanges((list) => {
      const last = list.at(-1);
      return last === undefined
        ? list
        : [...list.slice(0, -1), { ...last, answer: change(last.answer) }];
    });
  }, []);

  const ask = (question: string, context: AskContext) => {
    asked.current?.abort();
    const controller = new AbortController();
    asked.current = controller;
    const history = exchanges.flatMap((e) =>
      e.answer.reply === undefined ? [] : [{ question: e.question, reply: e.answer.reply }],
    );
    const selected = context.selection.map((m) => m.objectid);
    setExchanges((list) => [
      ...list.slice(-(KEPT - 1)),
      { question, selected: selected.slice(0, SELECTED_KEPT), answer: { steps: [] } },
    ]);
    setBusy(true);
    let ended = false;
    void sendForLines<Event>(
      "/assistant",
      {
        instruction: question,
        selection: selected,
        ...(context.changeSet === undefined ? {} : { changeSet: context.changeSet }),
        history: history.slice(-KEPT),
      },
      (event) => {
        if ("step" in event) answering((a) => ({ ...a, steps: [...a.steps, event.step] }));
        else {
          ended = true;
          answering((a) => ({ ...a, ...event }));
        }
      },
      controller.signal,
    ).then((sent) => {
      if (controller.signal.aborted) return;
      setBusy(false);
      if (!sent.ok) answering((a) => ({ ...a, error: sent.message }));
      else if (!ended) answering((a) => ({ ...a, error: "The server stopped before replying." }));
    });
  };

  const stop = () => {
    asked.current?.abort();
    setBusy(false);
    answering((a) => ({
      ...a,
      error: "Stopped. A step under way may still have added to a draft change set.",
    }));
  };

  return {
    exchanges,
    busy,
    saved,
    ask,
    stop,
    clear: () => {
      asked.current?.abort();
      setBusy(false);
      setExchanges([]);
    },
  };
}

function restore(): readonly Exchange[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(kept) ? (kept as Exchange[]) : [];
  } catch {
    // The browser may disallow storage, or hold what an older EPSq stored: start afresh.
    return [];
  }
}

/** Store the conversation without the files tools made, which can be large. */
function store(exchanges: readonly Exchange[]): boolean {
  const light = exchanges.map((e) => ({
    ...e,
    answer: {
      ...e.answer,
      steps: e.answer.steps.map((s) =>
        s.file === undefined ? s : { ...s, file: { name: s.file.name, type: s.file.type } },
      ),
    },
  }));
  try {
    localStorage.setItem(KEY, JSON.stringify(light));
    return true;
  } catch {
    return false;
  }
}

interface Availability {
  readonly available: boolean;
  readonly reason?: string;
  readonly provider?: string;
  readonly model?: string;
}

/** What one can ask, offered before the first question; the first asks EPSq itself. */
const EXAMPLES = [
  "What can you do?",
  "Which buildings have no roof type?",
  "How many buildings of each function are there, and how tall are they on average?",
  "Export the buildings without a roof type as a table",
];

/** The Assistant tab: the conversation, and where to ask. */
export function AssistantPanel(props: {
  readonly conversation: Conversation;
  readonly context: AskContext;
  readonly onSelect: (members: readonly Member[]) => void;
  readonly onGoTo: (objectid: string) => void;
  readonly onOpenDraft: (changeSet: string) => void;
}) {
  const { conversation, context } = props;
  const editing = useEditing();
  const availability = useResource<Availability>("/assistant", "Checking for a language model");
  const [question, setQuestion] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const shown = conversation.exchanges.at(-1)?.answer;
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows each new step or reply.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [shown]);

  const ready = availability?.status === "ok" && availability.data.available;
  const unavailable =
    editing.readOnly !== undefined
      ? `Read-only: ${editing.readOnly}`
      : availability?.status === "error"
        ? `Could not reach the assistant: ${availability.message}`
        : availability?.status === "ok" && !ready
          ? (availability.data.reason ?? "No language model is set up.")
          : undefined;
  const ask = (words: string) => {
    if (words.trim() === "" || !ready) return;
    conversation.ask(words.trim(), context);
    setQuestion("");
  };

  return (
    <div className="assistant">
      {conversation.exchanges.length > 0 && (
        <header className="assistant-header">
          <button
            type="button"
            className="link-button"
            disabled={conversation.busy}
            onClick={conversation.clear}
          >
            <Icon name="new" size={16} /> New conversation
          </button>
        </header>
      )}
      {unavailable !== undefined && (
        <p className="import-problem" role="status">
          {unavailable}{" "}
          {editing.readOnly === undefined && window.location.protocol === "epsq:" && (
            <a href={SETTINGS_URL} target="_blank" rel="noreferrer">
              Set up a language model
            </a>
          )}
        </p>
      )}
      <div className="assistant-thread">
        {conversation.exchanges.length === 0 && ready && (
          <div className="ask-examples">
            <span className="muted">For example</span>
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                className="link-button"
                onClick={() => ask(example)}
              >
                {example}
              </button>
            ))}
          </div>
        )}
        {conversation.exchanges.map((exchange, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: exchanges are only appended.
          <section key={i} className="assistant-exchange">
            <p className="assistant-question">{exchange.question}</p>
            <AnswerView
              answer={exchange.answer}
              selected={exchange.selected}
              onSelect={props.onSelect}
              onGoTo={props.onGoTo}
              onOpenDraft={props.onOpenDraft}
            />
          </section>
        ))}
        {conversation.busy && <Progress />}
        <div ref={end} />
      </div>
      <form
        className="assistant-ask"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <label htmlFor="assistant-input" className="muted">
          Ask about the model, or say what to prepare. Changes come back as a draft{" "}
          <Term topic="change-set">change set</Term> for you to review.
        </label>
        <textarea
          id="assistant-input"
          className="input"
          rows={2}
          value={question}
          disabled={!ready}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(question);
            }
          }}
          placeholder="e.g. Which buildings have no roof type?"
        />
        <Context context={context} />
        <div className="assistant-actions">
          <PanelHelp topic="ask" name="the Assistant" />
          {conversation.busy ? (
            <button type="button" className="button" onClick={conversation.stop}>
              Stop
            </button>
          ) : (
            <button type="submit" className="button primary" disabled={!ready}>
              Ask
            </button>
          )}
        </div>
      </form>
      <p className="ask-footer muted">
        {availability?.status === "ok" && ready
          ? `Answered by ${availability.data.provider} ${availability.data.model}. `
          : ""}
        It prepares drafts; only you commit.
        {!conversation.saved && " Your browser could not keep this conversation for next time."}
      </p>
    </div>
  );
}

/** What the next question goes with: the selection, and the draft open in the editor. */
function Context(props: { readonly context: AskContext }) {
  const { selection, changeSet } = props.context;
  const [only] = selection;
  return (
    <>
      {selection.length > 0 && (
        <p className="ask-context muted">
          <Icon name="select" size={16} />
          With the selection:{" "}
          {selection.length === 1 && only !== undefined
            ? `${classLabel(only.className)} ${only.objectid}`
            : `${selection.length.toLocaleString()} features`}
        </p>
      )}
      {changeSet !== undefined && (
        <p className="ask-context muted">
          <Icon name="draft" size={16} />
          Changes can go into the open draft
        </p>
      )}
    </>
  );
}

/** Seconds since the question went, so a long answer is seen to be under way. */
function Progress() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="ask-progress" role="status">
      <div className="progress-bar" aria-hidden="true" />
      <span className="muted">Working for {seconds} s.</span>
    </div>
  );
}
