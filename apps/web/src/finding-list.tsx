/**
 * The findings of the open change set, as its panel lists them: those of the same problem as one
 * entry that unfolds, each with the feature it is on and, where the rule allows it, a way to
 * accept one or all of them with a reason.
 */
import { type ReactNode, useState } from "react";
import type { StoredFinding } from "./api-types.ts";
import { showChangeSetSection } from "./change-set-sections.tsx";
import { missingSource } from "./change-set-sources.tsx";
import { useEditing } from "./editing.tsx";
import { findingLabel, sameProblem } from "./findings.tsx";
import { useHelp } from "./help.tsx";

type OnSelect = (objectid: string) => void;

/** Every finding, one entry per problem. */
export function FindingList(props: {
  readonly findings: readonly StoredFinding[];
  readonly onSelectObject: OnSelect;
}) {
  if (props.findings.length === 0) return <p className="empty">No findings.</p>;
  return (
    <ul className="finding-list">
      {sameProblem(props.findings).map(([first, ...others]) =>
        others.length === 0 ? (
          <Finding key={first.id} finding={first} onSelectObject={props.onSelectObject}>
            <Accept findings={[first]} />
          </Finding>
        ) : (
          <FindingGroup
            key={`${first.status} ${first.waiverReason} ${first.kind}`}
            first={first}
            findings={[first, ...others]}
            onSelectObject={props.onSelectObject}
          />
        ),
      )}
    </ul>
  );
}

/** Findings of one problem: the first in full, the others when asked for. */
function FindingGroup(props: {
  readonly first: StoredFinding;
  readonly findings: readonly StoredFinding[];
  readonly onSelectObject: OnSelect;
}) {
  const { first, findings } = props;
  const [unfolded, setUnfolded] = useState(false);
  const features = new Set(findings.flatMap((f) => f.objectid ?? [])).size;
  return (
    <Finding finding={first} count={findings.length} onSelectObject={props.onSelectObject}>
      <Accept findings={findings} />
      <details className="inspector-more" onToggle={(e) => setUnfolded(e.currentTarget.open)}>
        <summary>
          All {findings.length.toLocaleString("en")} like this
          {features > 1 && `, on ${features.toLocaleString("en")} features`}
        </summary>
        {unfolded && (
          <ul className="finding-list">
            {findings.map((f) => (
              <Finding key={f.id} finding={f} onSelectObject={props.onSelectObject}>
                <Accept findings={[f]} />
              </Finding>
            ))}
          </ul>
        )}
      </details>
    </Finding>
  );
}

function Finding(props: {
  readonly finding: StoredFinding;
  /** How many findings it stands for, when more than itself. */
  readonly count?: number;
  readonly onSelectObject: OnSelect;
  readonly children: ReactNode;
}) {
  const { finding, count } = props;
  const { objectid } = finding;
  const needsSource = missingSource(finding);
  const editing = useEditing();
  const help = useHelp();
  // An accepted finding no longer asks for attention: it loses its severity's colour.
  const tone = finding.status === "waived" ? "finding-waived" : `severity-${finding.severity}`;
  return (
    <li className={`finding ${tone}`}>
      <span className="finding-severity">
        {findingLabel(finding)}
        {count !== undefined && ` · ${count.toLocaleString("en")}`}
      </span>
      <span className="finding-message">
        {needsSource ? "A source is required." : finding.message}
      </span>
      {objectid !== undefined && (
        <button
          type="button"
          className="link-button"
          onClick={() => props.onSelectObject(objectid)}
        >
          {objectid}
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
      {finding.status === "waived" && <span className="muted">Reason: {finding.waiverReason}</span>}
      {props.children}
    </li>
  );
}

/** Accepting open findings of one problem with a reason, where the rule allows it. */
function Accept(props: { readonly findings: readonly StoredFinding[] }) {
  const { findings } = props;
  const editing = useEditing();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  if (!editing.canEdit || !findings.every((f) => f.status === "open" && f.waivable)) return null;
  const all = findings.length > 1 ? ` all ${findings.length.toLocaleString("en")}` : "";
  if (!asking) {
    return (
      <button type="button" className="link-button" onClick={() => setAsking(true)}>
        Accept{all} with a reason…
      </button>
    );
  }
  return (
    <form
      className="inline-form"
      onSubmit={async (event) => {
        event.preventDefault();
        const ids = findings.map((f) => f.id);
        if (await editing.waive(ids, reason)) setAsking(false);
      }}
    >
      <input
        className="input"
        aria-label={`Why is this acceptable${all === "" ? "" : `, for${all}`}?`}
        placeholder="Why is this acceptable?"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          setAsking(false);
        }}
        required
        // biome-ignore lint/a11y/noAutofocus: the reason is what the person asked to give.
        autoFocus
      />
      <button type="submit" className="button" disabled={editing.busy}>
        Accept{all}
      </button>
      <button type="button" className="button" onClick={() => setAsking(false)}>
        Cancel
      </button>
    </form>
  );
}
