import {
  collectClassChanges,
  collectCreations,
  collectEdits,
  collectMerges,
  collectRemovals,
  collectReshapes,
  collectSplits,
  collectTextures,
  featureObjectids,
} from "@epsq/core";
import { useEffect, useRef, useState } from "react";
import { useResource } from "./api.ts";
import type { ChangeSetSummary } from "./api-types.ts";
import { Brand } from "./Brand.tsx";
import { CommandBar, useCommandBar } from "./CommandBar.tsx";
import type { Member } from "./Completeness.tsx";
import { usePublishCommands } from "./commands.tsx";
import { plural } from "./commit-summary.ts";
import { useEditing } from "./editing.tsx";
import { Term, useHelp } from "./help.tsx";
import { Icon } from "./icons.tsx";

/**
 * Always visible: what you are working on, why, and its state (docs/ux/guidelines.md).
 * Committing and discarding ask for an explicit confirmation, inline: neither can be undone.
 */
export function ChangeSetBar(props: {
  /** Show the change set's list of changes and its commit. */
  readonly onReview: () => void;
  /** What is selected, for the command bar's questions, and how to select. */
  readonly selection: readonly Member[];
  readonly onSelect: (members: readonly Member[]) => void;
}) {
  const editing = useEditing();
  const help = useHelp();
  const command = useCommandBar();
  const { open } = editing;

  return (
    <header className="change-set-bar">
      <Brand />
      {editing.checkingAccess ? (
        <span className="muted">Checking editing access…</span>
      ) : editing.readOnly !== undefined ? (
        <span className="muted">Read-only · {editing.readOnly}</span>
      ) : open === undefined ? (
        <NoChangeSet />
      ) : (
        <OpenChangeSet onReview={props.onReview} />
      )}
      {editing.problem !== undefined && (
        <span className="bar-problem" role="alert">
          <span aria-hidden="true">⚠ </span>
          {editing.problem}
        </span>
      )}
      <button type="button" className="button bar-help" onClick={() => help.open()}>
        Help
      </button>
      <button
        type="button"
        className="button shortcut-button"
        title="Find a command or ask EPSq (⌘K / Ctrl+K)"
        onClick={() => command.setOpen(true)}
      >
        <Icon name="ask" size={16} />
        Ask or find <kbd className="shortcut">⌘K</kbd>
      </button>
      {command.open && (
        <CommandBar
          selection={props.selection}
          onSelect={props.onSelect}
          onClose={() => command.setOpen(false)}
        />
      )}
    </header>
  );
}

/** The change sets that can still be worked on: validated ones first, then drafts. */
function useResumable(): ChangeSetSummary[] {
  const { dataVersion } = useEditing();
  const drafts = useResource<ChangeSetSummary[]>(
    "/change-sets?status=draft",
    "Loading change sets",
    dataVersion,
  );
  const validated = useResource<ChangeSetSummary[]>(
    "/change-sets?status=validated",
    "Loading change sets",
    dataVersion,
  );
  return [
    ...(validated?.status === "ok" ? validated.data : []),
    ...(drafts?.status === "ok" ? drafts.data : []),
  ];
}

function NoChangeSet() {
  const editing = useEditing();
  const [starting, setStarting] = useState(false);
  const [intent, setIntent] = useState("");
  usePublishCommands("change-set", [{ name: "New change set…", run: () => setStarting(true) }]);
  const resumable = useResumable();

  if (starting) {
    return (
      <form
        className="bar-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (await editing.create(intent)) setStarting(false);
        }}
      >
        <label htmlFor="intent" className="muted">
          What is this change for?
        </label>
        <input
          id="intent"
          className="input"
          value={intent}
          onChange={(e) => setIntent(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            setStarting(false);
          }}
          placeholder="e.g. Update building functions from the 2026 survey"
          required
          // biome-ignore lint/a11y/noAutofocus: the field is the only thing the person asked for.
          autoFocus
        />
        <button type="submit" className="button primary" disabled={editing.busy}>
          Start
        </button>
        <button type="button" className="button" onClick={() => setStarting(false)}>
          Cancel
        </button>
      </form>
    );
  }
  return (
    <>
      <span className="muted">
        No <Term topic="change-set">change set</Term> open
      </span>
      <button type="button" className="button primary" onClick={() => setStarting(true)}>
        New change set
      </button>
      {resumable.length > 0 && (
        <select
          className="input bar-resume"
          aria-label="Resume a change set"
          value=""
          onChange={(e) => editing.openChangeSet(e.target.value)}
        >
          <option value="" disabled>
            Resume… ({resumable.length})
          </option>
          {resumable.map((c) => (
            <option key={c.id} value={c.id}>
              {c.intent} · {c.status} · {c.authorName}
            </option>
          ))}
        </select>
      )}
    </>
  );
}

function OpenChangeSet(props: { readonly onReview: () => void }) {
  const editing = useEditing();
  const view = editing.open;
  const frozen = !editing.canEdit;
  const busy = editing.busy ? "EPSq is busy with the change set" : undefined;
  const { undoName, redoName, undo, redo } = editing;
  usePublishCommands("change-set", [
    ...(frozen
      ? []
      : [
          {
            name: undoName === undefined ? "Undo" : `Undo: ${undoName}`,
            chord: "⌘Z",
            unavailable: busy ?? (undoName === undefined ? "Nothing to undo" : undefined),
            run: () => void undo(),
          },
          {
            name: redoName === undefined ? "Redo" : `Redo: ${redoName}`,
            chord: "⇧⌘Z",
            unavailable: busy ?? (redoName === undefined ? "Nothing to redo" : undefined),
            run: () => void redo(),
          },
          {
            name: "Check the change set again",
            unavailable: busy,
            run: () => void editing.validate(),
          },
        ]),
    { name: "Review and commit the change set", run: props.onReview },
    { name: "Close the change set", run: () => editing.openChangeSet(undefined) },
  ]);
  // ⌘Z and ⇧⌘Z (Ctrl on other systems), except where text is typed, which keeps its own undo.
  useEffect(() => {
    if (frozen) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      event.preventDefault();
      void (event.shiftKey ? redo() : undo());
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [frozen, undo, redo]);
  if (view === undefined) return null;
  const { changeSet, findings } = view;
  const changes = changeCount(changeSet.operations);
  // A committed or rejected change set's findings are history, not problems (findings.tsx).
  const live = changeSet.status === "draft" || changeSet.status === "validated";
  const unresolved = live ? findings.filter((f) => f.status === "open") : [];
  const problems = unresolved.filter((f) => f.blocking).length;
  const notes = unresolved.length - problems;

  return (
    <>
      <span className={`status-chip status-${changeSet.status}`}>{changeSet.status}</span>
      <span className="bar-intent" title={changeSet.intent}>
        {changeSet.intent}
      </span>
      <span className="muted bar-counts" aria-live="polite">
        {plural(changes, "change")}
        {problems > 0 && ` · ${plural(problems, "problem")}`}
        {notes > 0 && ` · ${plural(notes, "note")}`}
        {editing.busy && " · checking…"}
      </span>
      {!frozen && (
        <button
          type="button"
          className="button primary"
          onClick={props.onReview}
          title="The list of changes, their findings and sources, and Commit"
        >
          Review and commit
        </button>
      )}
      <button
        type="button"
        className="button"
        title="Keep this change set and work without one"
        onClick={() => editing.openChangeSet(undefined)}
      >
        Close
      </button>
    </>
  );
}

/**
 * Properties edited plus features added, reshaped, split, merged or given another class and
 * textures laid or taken off: the bar's change count.
 */
function changeCount(operations: Parameters<typeof collectEdits>[0]): number {
  const creations = [...collectCreations(operations).values()];
  const splits = [...collectSplits(operations).values()];
  const createdIds = new Set(
    [...creations, ...splits.flatMap((s) => s.pieces)].flatMap(featureObjectids),
  );
  const edits = [...collectEdits(operations)].filter(([id]) => !createdIds.has(id));
  return (
    creations.length +
    collectReshapes(operations).size +
    splits.length +
    collectMerges(operations).size +
    collectRemovals(operations).size +
    collectTextures(operations).length +
    collectClassChanges(operations).size +
    edits.reduce((n, [, properties]) => n + properties.size, 0)
  );
}

/**
 * Start or resume a change set and continue the requested edit. The dialog keeps the
 * prompt visible when the inspector is folded (docs/ux/guidelines.md).
 */
export function StartChangeSet(props: {
  /** What needs it, as a sentence start: "A new building". */
  readonly purpose: string;
  readonly onStarted: () => void;
  readonly onCancel: () => void;
}) {
  const editing = useEditing();
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [intent, setIntent] = useState("");
  const resumable = useResumable();
  useEffect(() => {
    if (dialog.current?.open === false) dialog.current.showModal();
    // showModal focuses the first control, the help link; the question is what is asked.
    field.current?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="help-dialog start-change-set"
      aria-labelledby="start-change-set-title"
      onClose={props.onCancel}
    >
      <header className="help-header">
        <h2 id="start-change-set-title">Start a change set</h2>
      </header>
      <p className="support">
        {props.purpose} needs a <Term topic="change-set">change set</Term>.
      </p>
      <form
        className="fields"
        onSubmit={async (event) => {
          event.preventDefault();
          if (await editing.create(intent)) props.onStarted();
        }}
      >
        <div className="field">
          <label htmlFor="start-intent">What is this change for?</label>
          <input
            ref={field}
            id="start-intent"
            className="input"
            value={intent}
            onChange={(e) => setIntent(e.target.value)}
            placeholder="e.g. New buildings from the 2026 survey"
            required
          />
        </div>
        {resumable.length > 0 && (
          <div className="field">
            <label htmlFor="start-resume">Resume a change set</label>
            <select
              id="start-resume"
              className="input"
              value=""
              onChange={(e) => {
                editing.openChangeSet(e.target.value);
                props.onStarted();
              }}
            >
              <option value="" disabled>
                Choose… ({resumable.length})
              </option>
              {resumable.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.intent} · {c.status} · {c.authorName}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="editor-actions">
          <button type="submit" className="button primary" disabled={editing.busy}>
            Start and go on
          </button>
          <button type="button" className="link-button" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
