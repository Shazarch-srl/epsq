/**
 * The Changes tab (docs/ux/guidelines.md): the open change set, named at the top, then in
 * folding sections what it changes, each change undoable; what the checks found, with the fix
 * at hand; its sources; and the review that ends in Commit, the one irreversible act.
 */
import { useState } from "react";
import type { FeatureVersion, StoredFinding } from "./api-types.ts";
import { ChangeSetReview } from "./ChangeSetReview.tsx";
import { ChangeList, changeCount } from "./change-list.tsx";
import { showChangeSetSection, useSectionRequests } from "./change-set-sections.tsx";
import { missingSource, Sources } from "./change-set-sources.tsx";
import { useEditing } from "./editing.tsx";
import { findingLabel } from "./findings.tsx";
import { Term, useHelp } from "./help.tsx";
import { Section } from "./inspector-parts.tsx";

/** The Changes tab: the change set open in the editor, or how to open one. */
export function ChangeSetPanel(props: {
  readonly onSelectObject: (objectid: string, version?: number) => void;
  readonly onSelectNew: (objectid: string) => void;
  readonly onCommitted: (versions: readonly FeatureVersion[]) => void;
}) {
  const editing = useEditing();
  const requested = useSectionRequests();
  const { open } = editing;
  if (open === undefined) {
    return (
      <p className="empty">
        No <Term topic="change-set">change set</Term> open. Start one, or resume one, from the top
        bar: your changes gather here for you to review and commit.
      </p>
    );
  }
  const { changeSet, findings } = open;
  // A committed or rejected change set's findings are history, not problems (findings.tsx).
  const live = changeSet.status === "draft" || changeSet.status === "validated";
  const unresolved = live ? findings.filter((f) => f.status === "open") : [];
  const blocking = unresolved.filter((f) => f.blocking).length;
  return (
    <div className="change-set-panel">
      <header className="change-set-header">
        <span className={`status-chip status-${changeSet.status}`}>{changeSet.status}</span>
        <h3 title={changeSet.intent}>{changeSet.intent}</h3>
      </header>
      <Section
        id="change-set-changes"
        icon="edit"
        title="Changes"
        count={changeCount(changeSet.operations)}
      >
        <ChangeList onSelectObject={props.onSelectObject} onSelectNew={props.onSelectNew} />
      </Section>
      {changeSet.status !== "rejected" && (
        <Section
          id="change-set-findings"
          icon={blocking > 0 ? "error" : "warning"}
          title="Findings"
          count={unresolved.length}
          tone={blocking > 0 ? "error" : unresolved.length > 0 ? "warning" : undefined}
          explain="What the checks found in the changes: a problem blocks the commit until it is fixed, or accepted with a reason where the rule allows it."
          reveal={requested("findings")}
        >
          <Findings findings={findings} onSelectObject={props.onSelectObject} />
        </Section>
      )}
      <Section
        id="change-set-sources"
        icon="source"
        title="Sources"
        count={changeSet.sourceIds.length}
        explain="Where the changes come from: a survey, a dataset, an import. Every change set cites at least one."
        reveal={requested("sources")}
      >
        <Sources onSelectObject={props.onSelectObject} />
      </Section>
      <Section
        id="change-set-review"
        icon="commit"
        title="Review and commit"
        reveal={requested("review")}
      >
        <ChangeSetReview onCommitted={props.onCommitted} />
      </Section>
    </div>
  );
}

function Findings(props: {
  readonly findings: readonly StoredFinding[];
  readonly onSelectObject: (objectid: string) => void;
}) {
  if (props.findings.length === 0) return <p className="empty">No findings.</p>;
  return (
    <ul className="finding-list">
      {props.findings.map((f) => (
        <Finding key={f.id} finding={f} onSelectObject={props.onSelectObject} />
      ))}
    </ul>
  );
}

function Finding(props: {
  readonly finding: StoredFinding;
  readonly onSelectObject: (objectid: string) => void;
}) {
  const { finding } = props;
  const needsSource = missingSource(finding);
  const editing = useEditing();
  const help = useHelp();
  const [waiving, setWaiving] = useState(false);
  const [reason, setReason] = useState("");
  const canWaive = finding.status === "open" && finding.waivable && editing.canEdit;

  return (
    <li className={`finding severity-${finding.severity} finding-${finding.status}`}>
      <span className="finding-severity">{findingLabel(finding)}</span>
      <span className="finding-message">
        {needsSource ? "A source is required." : finding.message}
      </span>
      {finding.objectid !== undefined && (
        <button
          type="button"
          className="link-button"
          onClick={() => finding.objectid && props.onSelectObject(finding.objectid)}
        >
          {finding.objectid}
        </button>
      )}
      {needsSource && editing.canEdit && (
        <button
          type="button"
          className="link-button"
          onClick={() => showChangeSetSection("sources")}
        >
          Add a source…
        </button>
      )}
      {help.showNames && <code className="muted">{finding.ruleId}</code>}
      {finding.status === "waived" && (
        <span className="muted">Accepted: {finding.waiverReason}</span>
      )}
      {canWaive &&
        (waiving ? (
          <form
            className="inline-form"
            onSubmit={async (event) => {
              event.preventDefault();
              if (await editing.waive(finding.id, reason)) setWaiving(false);
            }}
          >
            <input
              className="input"
              aria-label="Why is this finding acceptable?"
              placeholder="Why is this acceptable?"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                e.preventDefault();
                setWaiving(false);
              }}
              required
              // biome-ignore lint/a11y/noAutofocus: the reason is what the person asked to give.
              autoFocus
            />
            <button type="submit" className="button" disabled={editing.busy}>
              Accept
            </button>
            <button type="button" className="button" onClick={() => setWaiving(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <button type="button" className="link-button" onClick={() => setWaiving(true)}>
            Accept with a reason…
          </button>
        ))}
    </li>
  );
}
