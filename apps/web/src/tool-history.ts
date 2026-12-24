/**
 * Undo inside a tool under way: ⌘Z takes back its last step (a corner put down, a height
 * dragged, a roof chosen) before it takes back anything of the change set, so a shape can be
 * tried without fear. The steps go when the tool ends; what it added is then one step of the
 * change set (guidelines, "Reversible until commit").
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

interface Steps<T> {
  readonly past: readonly T[];
  readonly future: readonly T[];
  /** What the last step changes; the same change again goes on with that step. */
  readonly open: string | undefined;
}

const NONE = { past: [], future: [], open: undefined } as const;

/** The steps once `state` is about to change; `what` changes merge while they follow each other. */
export function withStep<T>(steps: Steps<T>, state: T, what?: string): Steps<T> {
  if (what !== undefined && what === steps.open) return steps;
  return { past: [...steps.past, state], future: [], open: what };
}

/** The state before the last step, and the steps left; undefined with nothing to take back. */
export function stepBack<T>(steps: Steps<T>, state: T) {
  const to = steps.past.at(-1);
  if (to === undefined) return undefined;
  const future = [...steps.future, state];
  return { to, steps: { past: steps.past.slice(0, -1), future, open: undefined } };
}

/** The state after the last step taken back, and the steps left; undefined with none. */
export function stepForward<T>(steps: Steps<T>, state: T) {
  const to = steps.future.at(-1);
  if (to === undefined) return undefined;
  const past = [...steps.past, state];
  return { to, steps: { past, future: steps.future.slice(0, -1), open: undefined } };
}

/** What the view does with a tool's steps. */
export interface ToolHistory {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  undo(): void;
  redo(): void;
  /** The change under way is done: the next one is a step of its own. */
  settle(): void;
  /** Take the last step back as if it never was. */
  abandon(): void;
}

/** What a tool does with its own steps. */
export interface ToolSteps extends ToolHistory {
  /** Call before a change; changes of the same `what` in a row are one step. */
  record(what?: string): void;
  clear(): void;
}

/** The steps of a tool whose state `current` reads and `restore` puts back. */
export function useToolSteps<T>(current: () => T, restore: (state: T) => void): ToolSteps {
  const [steps, setSteps] = useState<Steps<T>>(NONE);
  // Mirrors the state, for changes that follow each other faster than the renders.
  const latest = useRef<Steps<T>>(steps);
  const tool = useRef({ current, restore });
  tool.current = { current, restore };
  const actions = useMemo(() => {
    const keep = (next: Steps<T>) => {
      latest.current = next;
      setSteps(next);
    };
    const go = (step: typeof stepBack<T>) => {
      const found = step(latest.current, tool.current.current());
      if (found === undefined) return;
      keep(found.steps);
      tool.current.restore(found.to);
    };
    return {
      record: (what?: string) => keep(withStep(latest.current, tool.current.current(), what)),
      clear: () => keep(NONE),
      undo: () => go(stepBack),
      redo: () => go(stepForward),
      settle: () => keep({ ...latest.current, open: undefined }),
      abandon() {
        const { future } = latest.current;
        go(stepBack);
        keep({ ...latest.current, future });
      },
    };
  }, []);
  const canUndo = steps.past.length > 0;
  const canRedo = steps.future.length > 0;
  return useMemo(() => ({ ...actions, canUndo, canRedo }), [actions, canUndo, canRedo]);
}

/**
 * ⌘Z and ⇧⌘Z (Ctrl elsewhere) on the tool under way while it has steps, except where text is
 * typed, which keeps its own undo; then they are the change set's again.
 */
export function useToolUndoKeys(history: ToolHistory | undefined) {
  const current = useRef(history);
  current.current = history;
  const onKey = useCallback((event: KeyboardEvent) => {
    const tool = current.current;
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
    if (tool === undefined || !(event.shiftKey ? tool.canRedo : tool.canUndo)) return;
    // Before the change set's own ⌘Z, which listens on the document too.
    event.preventDefault();
    event.stopPropagation();
    if (event.shiftKey) tool.redo();
    else tool.undo();
  }, []);
  useEffect(() => {
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [onKey]);
}
