/**
 * The tool under way, over the 3D view (docs/ux/guidelines.md, "Tools speak where the pointer
 * is"): its step, what to do next and where, the keys that help and its problems. The same
 * place says briefly why a tool cannot start, what a stray click is waiting for, and how a
 * tool ended.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useEditing } from "../editing.tsx";
import { Icon } from "../icons.tsx";
import type { ToolGuide, ToolKind } from "./guide-parts.ts";

/** The inspector element that holds the fields of the tool under way. */
export const TOOL_FIELDS_ID = "tool-fields";

/** What ⌘Z does while the tool under way has steps of its own. */
const UNDO = { keys: "⌘Z", does: "undo the last step" };

/** How long a notice stays, in milliseconds: long enough to read two short lines. */
const NOTICE_MS = 5000;
/** How long the tool's fields stay outlined when pointed at. */
const ATTENTION_MS = 1500;
let attentionTimer: ReturnType<typeof setTimeout> | undefined;

/** Points at the tool's fields in the inspector; with `focus`, the first field takes the focus. */
export function showToolFields(focus: boolean) {
  const fields = document.getElementById(TOOL_FIELDS_ID);
  if (fields === null) return;
  fields.classList.add("attention");
  clearTimeout(attentionTimer);
  attentionTimer = setTimeout(() => fields.classList.remove("attention"), ATTENTION_MS);
  if (!focus) return;
  const first = fields.querySelector<HTMLElement>(
    "input:not([disabled]), select:not([disabled]), textarea:not([disabled])",
  );
  (first ?? fields).focus();
}

export interface Notice {
  readonly id: number;
  readonly text: string;
  readonly problem: boolean;
}

/** A short notice over the 3D view, gone after a few seconds or replaced by the next one. */
export function useNotice() {
  const [notice, setNotice] = useState<Notice>();
  const count = useRef(0);
  const say = useCallback((text: string, problem = false) => {
    count.current += 1;
    setNotice({ id: count.current, text, problem });
  }, []);
  useEffect(() => {
    if (notice === undefined) return;
    const timer = setTimeout(() => setNotice(undefined), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  return { notice, say };
}

/**
 * Says how a tool ended, once it ends: added to the change set, or left without a change.
 * Picking a point ends quietly: the panel that asked for it shows what came of it.
 */
export function useToolEnded(guide: ToolGuide | undefined, say: (text: string) => void) {
  const editing = useEditing();
  const changes = editing.open?.changeSet.operations.length ?? 0;
  const running = useRef<{ kind: ToolKind; name: string; changes: number }>(undefined);
  const kind = guide?.kind;
  const name = guide?.name;
  useEffect(() => {
    const run = running.current;
    if (kind !== undefined && name !== undefined) {
      running.current = { kind, name, changes: run?.kind === kind ? run.changes : changes };
      return;
    }
    running.current = undefined;
    if (run === undefined || run.kind === "point") return;
    say(
      changes > run.changes
        ? `${run.name}: added to the change set.`
        : `${run.name} ended without a change.`,
    );
  }, [kind, name, changes, say]);
}

/** Enter adds what the tool made, wherever the focus is, except where it types or presses. */
export function useEnterAdds(add: (() => void) | undefined) {
  const current = useRef(add);
  current.current = add;
  const ready = add !== undefined;
  useEffect(() => {
    if (!ready) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest("input, textarea, select, button, a, summary") !== null
      ) {
        return;
      }
      event.preventDefault();
      current.current?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [ready]);
}

/** The guide of the tool under way, and the last notice; either may be missing. */
export function ToolGuidePanel(props: {
  readonly guide: ToolGuide | undefined;
  readonly notice: Notice | undefined;
  readonly partSideLabel: string | undefined;
}) {
  const { guide, notice, partSideLabel } = props;
  const noticeLine = notice !== undefined && (
    <p
      key={notice.id}
      className={notice.problem ? "tool-notice problem" : "tool-notice"}
      role="status"
    >
      {notice.problem && <Icon name="warning" size={16} />}
      {notice.text}
    </p>
  );
  if (guide === undefined) {
    return notice === undefined ? null : (
      <div className="viewport-overlay tool-guide only-notice">{noticeLine}</div>
    );
  }
  // Every tool with steps of its own says so the same way.
  const keys = guide.history?.canUndo
    ? [...guide.keys.slice(0, -1), UNDO, ...guide.keys.slice(-1)]
    : guide.keys;
  return (
    <div className="tool-guide-stack">
      {partSideLabel !== undefined && <p className="part-side-caption">{partSideLabel}</p>}
      <section className="viewport-overlay tool-guide" aria-label={guide.name}>
        <header className="tool-guide-header">
          <p>
            <strong>{guide.name}</strong>
            {guide.step !== undefined && <span className="muted"> · {guide.step}</span>}
          </p>
          <button
            type="button"
            className="icon-button tool-guide-close"
            aria-label={guide.end.name}
            aria-keyshortcuts="Escape"
            title={`${guide.end.name} (Esc)`}
            onClick={guide.end.run}
          >
            <Icon name="close" size={16} />
          </button>
        </header>
        <p className={`tool-guide-next tool-guide-next--${guide.where}`} aria-live="polite">
          {guide.where === "inspector" && <Icon name="fold-right" size={16} />}
          <span>
            {guide.next}
            {guide.where === "waiting" ? "…" : ""}
          </span>
          {guide.where === "inspector" && (
            <button type="button" className="link-button" onClick={() => showToolFields(true)}>
              {guide.fieldProblems > 0 ? "Show the problem" : "Go to the fields"}
            </button>
          )}
        </p>
        {guide.actions.length > 0 && (
          <div className="tool-guide-actions">
            {guide.actions.map((action) => (
              <button key={action.name} type="button" className="button" onClick={action.run}>
                {action.name}
              </button>
            ))}
          </div>
        )}
        {keys.length > 0 && (
          <ul className="tool-keys" aria-label="Keys">
            {keys.map((hint) => (
              <li key={hint.keys}>
                <kbd className="shortcut">{hint.keys}</kbd> {hint.does}
              </li>
            ))}
          </ul>
        )}
        {guide.notes.map((note) => (
          <p key={note} className="muted">
            {note}
          </p>
        ))}
        {guide.problems.length > 0 && (
          <ul className="tool-guide-problems" role="alert">
            {guide.problems.map((problem) => (
              <li key={problem}>
                <Icon name="error" size={16} />
                {problem}
              </li>
            ))}
          </ul>
        )}
        {noticeLine}
      </section>
    </div>
  );
}
