/**
 * The Assistant's conversation (docs/architecture/llm-tools.md): the questions, the answers
 * streamed step by step from the server, and what the model selects, which the editor selects
 * as the step arrives. It is kept in the browser, so it is there on the next visit.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { usePendingActivity, useTrackActivity } from "./activity.tsx";
import { sendForLines } from "./api.ts";
import type { Answer, Step } from "./ask.tsx";
import type { Member } from "./Completeness.tsx";
import { findAll } from "./FindResults.tsx";

/** One question, the objectids selected when it was asked, and its answer so far. */
export interface Exchange {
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

/**
 * The conversation, restored from the browser and saved there once each answer is in;
 * `onSelect` selects what the model selects.
 */
export function useConversation(onSelect: (members: readonly Member[]) => void): Conversation {
  const [exchanges, setExchanges] = useState<readonly Exchange[]>(restore);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(true);
  usePendingActivity("Waiting for the assistant", busy);
  const track = useTrackActivity();
  // The latest, as a step may arrive after the editor has moved on.
  const selecting = useRef(onSelect);
  selecting.current = onSelect;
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
        if ("step" in event) {
          answering((a) => ({ ...a, steps: [...a.steps, event.step] }));
          const query = event.step.selected?.query;
          if (query !== undefined) {
            void track("Selecting what the assistant chose", () => findAll(query)).then((found) =>
              found.ok
                ? selecting.current(found.data)
                : answering((a) => ({ ...a, error: `Could not select them: ${found.message}` })),
            );
          }
        } else {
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
