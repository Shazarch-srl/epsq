/**
 * The Assistant's conversation (docs/architecture/llm-tools.md): the questions, the answers
 * streamed step by step from the server, and what the model selects, which the editor selects
 * as the step arrives. It is kept in the browser, so it is there on the next visit, and a new
 * conversation puts it away with the past ones (`conversation-history.ts`) rather than losing it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { usePendingActivity, useTrackActivity } from "./activity.tsx";
import { sendForLines } from "./api.ts";
import type { Answer, Step } from "./ask.tsx";
import type { Member } from "./Completeness.tsx";
import { type PastConversation, putAway, restorePast, takeOut } from "./conversation-history.ts";
import { findAll } from "./FindResults.tsx";
import type { AttachedPhoto } from "./photo-attachment.ts";

/** One question, the objectids selected when it was asked, and its answer so far. */
export interface Exchange {
  readonly question: string;
  readonly selected: readonly string[];
  /** The names of the photos given with it; the photos themselves are not kept. */
  readonly photos?: readonly string[];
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
  /** The conversations put away, the latest first. */
  readonly past: readonly PastConversation[];
  ask(question: string, context: AskContext, photos: readonly AttachedPhoto[]): void;
  stop(): void;
  /** Puts the conversation away with the past ones and starts afresh. */
  startNew(): void;
  /** Takes the past conversation `id` up again, putting the one under way away. */
  reopen(id: string): void;
  /** Deletes the past conversation `id`. */
  forget(id: string): void;
}

/** One line of the server's stream. */
type Event = { readonly step: Step } | { readonly reply: string } | { readonly error: string };

const KEY = "epsq.assistant";
const PAST_KEY = "epsq.assistant.past";
/** What an answer cut short says. */
const STOPPED = "Stopped. A step under way may still have added to a draft change set.";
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
  const [past, setPast] = useState<readonly PastConversation[]>(() => restorePast(read(PAST_KEY)));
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
    if (busy) return;
    const now = keep(KEY, lighten(exchanges));
    const before = keep(
      PAST_KEY,
      past.map((c) => ({ ...c, exchanges: lighten(c.exchanges) })),
    );
    setSaved(now && before);
  }, [busy, exchanges, past]);

  const answering = useCallback((change: (answer: Answer) => Answer) => {
    setExchanges((list) => {
      const last = list.at(-1);
      return last === undefined
        ? list
        : [...list.slice(0, -1), { ...last, answer: change(last.answer) }];
    });
  }, []);

  const ask = (question: string, context: AskContext, photos: readonly AttachedPhoto[]) => {
    asked.current?.abort();
    const controller = new AbortController();
    asked.current = controller;
    const history = exchanges.flatMap((e) =>
      e.answer.reply === undefined ? [] : [{ question: e.question, reply: e.answer.reply }],
    );
    const selected = context.selection.map((m) => m.objectid);
    setExchanges((list) => [
      ...list.slice(-(KEPT - 1)),
      {
        question,
        selected: selected.slice(0, SELECTED_KEPT),
        ...(photos.length === 0 ? {} : { photos: photos.map((p) => p.name) }),
        answer: { steps: [] },
      },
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
        photos: photos.map(({ name, type, data, width, height }) => ({
          name,
          type,
          data,
          width,
          height,
        })),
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
    answering((a) => ({ ...a, error: STOPPED }));
  };
  /** The conversation under way, an answer still coming cut short, which ends it here. */
  const settled = (): readonly Exchange[] => {
    asked.current?.abort();
    setBusy(false);
    const last = exchanges.at(-1);
    return busy && last !== undefined
      ? [...exchanges.slice(0, -1), { ...last, answer: { ...last.answer, error: STOPPED } }]
      : exchanges;
  };
  const putAwayNow = (from: readonly PastConversation[]) =>
    putAway(from, settled(), { id: crypto.randomUUID(), now: new Date().toISOString() });

  return {
    exchanges,
    busy,
    saved,
    ask,
    stop,
    past,
    startNew: () => {
      setPast(putAwayNow(past));
      setExchanges([]);
    },
    reopen: (id) => {
      const { taken, rest } = takeOut(past, id);
      if (taken === undefined) throw new Error(`No past conversation ${id}`);
      setPast(putAwayNow(rest));
      setExchanges(taken.exchanges);
    },
    forget: (id) => setPast(takeOut(past, id).rest),
  };
}

function restore(): readonly Exchange[] {
  const kept = read(KEY);
  return Array.isArray(kept) ? (kept as Exchange[]) : [];
}

/** What the browser keeps under `key`; nothing when it holds nothing readable there. */
function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    // The browser may disallow storage, or hold what an older EPSq stored: start afresh.
    return undefined;
  }
}

/** Stores `value` under `key`; false when the browser would not. */
function keep(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** The exchanges without the files tools made, which can be large, to be stored. */
function lighten(exchanges: readonly Exchange[]): readonly Exchange[] {
  return exchanges.map((e) => ({
    ...e,
    answer: {
      ...e.answer,
      steps: e.answer.steps.map((s) =>
        s.file === undefined ? s : { ...s, file: { name: s.file.name, type: s.file.type } },
      ),
    },
  }));
}
