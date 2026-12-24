/**
 * The Changes tab (docs/ux/guidelines.md): the open change set, named at the top, then in
 * folding sections what it changes, each change undoable; what the checks found, with the fix
 * at hand; its sources; and the review that ends in Commit, the one irreversible act.
 */
import type { FeatureVersion } from "./api-types.ts";
import { ChangeSetReview } from "./ChangeSetReview.tsx";
import { ChangeList, changeCount } from "./change-list.tsx";
import { useSectionRequests } from "./change-set-sections.tsx";
import { Sources } from "./change-set-sources.tsx";
import { useEditing } from "./editing.tsx";
import { FindingList } from "./finding-list.tsx";
import { Term } from "./help.tsx";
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
          explain="What the checks found in the changes: a problem blocks the commit until it is fixed, or accepted with a reason where the rule allows it. Findings of the same problem are listed as one and can be accepted together."
          reveal={requested("findings")}
        >
          <FindingList findings={findings} onSelectObject={props.onSelectObject} />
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
