import { collectCreations, collectEdits, featureObjectids } from "@gromatica/core";
import { useState } from "react";
import { useResource } from "./api.ts";
import type { ChangeSetSummary, FeatureVersion } from "./api-types.ts";
import { Brand } from "./Brand.tsx";
import { CommandBar, useCommandBar } from "./CommandBar.tsx";
import { usePublishCommands } from "./commands.tsx";
import { useEditing } from "./editing.tsx";
import { Term, useHelp } from "./help.tsx";

/**
 * Always visible: what you are working on, why, and its state (docs/ux/guidelines.md).
 * Committing and discarding ask for an explicit confirmation, inline: neither can be undone.
 */
export function ChangeSetBar(props: {
  readonly onCommitted: (versions: readonly FeatureVersion[]) => void;
}) {
  const editing = useEditing();
  const help = useHelp();
  const command = useCommandBar();
  const { open } = editing;

  return (
    <header className="change-set-bar">
      <Brand />
      {editing.person === undefined ? (
        <span className="muted">Read-only · no person is identified, so nothing can be edited</span>
      ) : open === undefined ? (
        <NoChangeSet />
      ) : (
        <OpenChangeSet onCommitted={props.onCommitted} />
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
        title="Find a command or ask Gromatica (⌘K / Ctrl+K)"
        onClick={() => command.setOpen(true)}
      >
        Commands <kbd className="shortcut">⌘K</kbd>
      </button>
      {command.open && <CommandBar onClose={() => command.setOpen(false)} />}
    </header>
  );
}

function NoChangeSet() {
  const editing = useEditing();
  const [starting, setStarting] = useState(false);
  const [intent, setIntent] = useState("");
  usePublishCommands("change-set", [{ name: "New change set…", run: () => setStarting(true) }]);
  const drafts = useResource<ChangeSetSummary[]>("/change-sets?status=draft", editing.dataVersion);
  const validated = useResource<ChangeSetSummary[]>(
    "/change-sets?status=validated",
    editing.dataVersion,
  );
  const resumable = [
    ...(validated?.status === "ok" ? validated.data : []),
    ...(drafts?.status === "ok" ? drafts.data : []),
  ];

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
        No <Term topic="change-set">change set</Term> open · edits need one
      </span>
      <button type="button" className="button primary" onClick={() => setStarting(true)}>
        New change set
      </button>
      {resumable.length > 0 && (
        <select
          className="input"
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

function OpenChangeSet(props: {
  readonly onCommitted: (versions: readonly FeatureVersion[]) => void;
}) {
  const editing = useEditing();
  const [confirming, setConfirming] = useState<"commit" | "discard">();
  const view = editing.open;
  const frozen = !editing.canEdit;
  const busy = editing.busy ? "Gromatica is busy with the change set" : undefined;
  usePublishCommands("change-set", [
    ...(frozen
      ? []
      : [
          {
            name: "Validate the change set",
            unavailable: busy,
            run: () => void editing.validate(),
          },
          {
            name: "Commit the change set…",
            unavailable:
              busy ??
              (view?.changeSet.status === "validated"
                ? undefined
                : "Validate first: commits need a validated change set"),
            run: () => setConfirming("commit"),
          },
          {
            name: "Discard the change set…",
            unavailable: busy,
            run: () => setConfirming("discard"),
          },
        ]),
    { name: "Close the change set", run: () => editing.openChangeSet(undefined) },
  ]);
  if (view === undefined) return null;
  const { changeSet, findings } = view;
  const creations = [...collectCreations(changeSet.operations).values()];
  const createdIds = new Set(creations.flatMap(featureObjectids));
  const edited = [...collectEdits(changeSet.operations).keys()].filter(
    (id) => !createdIds.has(id),
  ).length;
  const created = creations.length;
  const committing = [
    edited > 0 ? `${plural(edited, "feature")} as new versions` : undefined,
    created > 0 ? plural(created, "new feature") : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(" and ");
  const open = findings.filter((f) => f.status === "open");
  const blocking = open.filter((f) => f.blocking).length;

  return (
    <>
      <span className={`status-chip status-${changeSet.status}`}>{changeSet.status}</span>
      <span className="bar-intent" title={changeSet.intent}>
        {changeSet.intent}
      </span>
      {confirming === undefined && (
        <span className="muted bar-counts">
          {plural(edited, "feature")} edited ·{created > 0 && ` ${created} new ·`}{" "}
          {plural(changeSet.sourceIds.length, "source")} ·{" "}
          {open.length === 0 ? "no open findings" : `${plural(open.length, "open finding")}`}
          {blocking > 0 && ` (${blocking} blocking)`}
        </span>
      )}
      {confirming !== undefined ? (
        <fieldset className="bar-form confirm">
          <legend className="visually-hidden">
            {confirming === "commit" ? "Confirm commit" : "Confirm discard"}
          </legend>
          <span>
            {confirming === "commit"
              ? `Commit ${committing || "nothing"}? This cannot be undone.`
              : "Discard this change set? It cannot be resumed; it stays in the ledger."}
          </span>
          <button
            type="button"
            className={confirming === "commit" ? "button primary" : "button danger"}
            disabled={editing.busy}
            onClick={async () => {
              if (confirming === "discard") {
                await editing.reject();
                setConfirming(undefined);
                return;
              }
              const versions = await editing.commit();
              setConfirming(undefined);
              if (versions !== undefined) props.onCommitted(versions);
            }}
          >
            {confirming === "commit" ? "Commit" : "Discard"}
          </button>
          <button type="button" className="button" onClick={() => setConfirming(undefined)}>
            Cancel
          </button>
        </fieldset>
      ) : frozen ? (
        <button type="button" className="button" onClick={() => editing.openChangeSet(undefined)}>
          Close
        </button>
      ) : (
        <>
          <button
            type="button"
            className="button"
            disabled={editing.busy}
            onClick={() => void editing.validate()}
          >
            Validate
          </button>
          <button
            type="button"
            className="button primary"
            disabled={editing.busy || changeSet.status !== "validated"}
            title={
              changeSet.status === "validated"
                ? "Write the edits as new feature versions"
                : "Validate first: commits need a validated change set"
            }
            onClick={() => setConfirming("commit")}
          >
            Commit…
          </button>
          <button
            type="button"
            className="button"
            disabled={editing.busy}
            title="Abandon this change set; it stays in the ledger"
            onClick={() => setConfirming("discard")}
          >
            Discard…
          </button>
          <button
            type="button"
            className="button"
            title="Keep this change set and work without one"
            onClick={() => editing.openChangeSet(undefined)}
          >
            Close
          </button>
        </>
      )}
    </>
  );
}

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

/**
 * Asked where a change set is needed (a creation tool, an edit) instead of a disabled control:
 * say what the change is for, and the action goes on (docs/ux/revision-plan.md, "No dead ends").
 */
export function StartChangeSet(props: {
  /** What needs it, as a sentence start: "A new building". */
  readonly purpose: string;
  readonly onStarted: () => void;
  readonly onCancel: () => void;
}) {
  const editing = useEditing();
  const [intent, setIntent] = useState("");
  return (
    <section className="new-building" aria-labelledby="start-change-set-title">
      <header>
        <h3 id="start-change-set-title" className="feature-title">
          Start a change set
        </h3>
        <p className="muted">
          {props.purpose} goes into a <Term topic="change-set">change set</Term>: it keeps what you
          change, why and from which sources, until you commit it.
        </p>
      </header>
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
            id="start-intent"
            className="input"
            value={intent}
            onChange={(e) => setIntent(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              props.onCancel();
            }}
            placeholder="e.g. New buildings from the 2026 survey"
            required
            // biome-ignore lint/a11y/noAutofocus: the field is the only thing the person asked for.
            autoFocus
          />
        </div>
        <div className="editor-actions">
          <button type="submit" className="button primary" disabled={editing.busy}>
            Start and go on
          </button>
          <button type="button" className="link-button" onClick={props.onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
