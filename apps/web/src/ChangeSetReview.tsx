import { useState } from "react";
import type { FeatureVersion } from "./api-types.ts";
import { committing } from "./commit-summary.ts";
import { useEditing } from "./editing.tsx";

/** What committing writes, and the commit itself, confirmed inline; discarding, likewise. */
export function ChangeSetReview(props: {
  readonly onCommitted: (versions: readonly FeatureVersion[]) => void;
}) {
  const editing = useEditing();
  const [confirming, setConfirming] = useState<"commit" | "discard">();
  const { open } = editing;
  if (open === undefined) return null;
  const { changeSet, findings } = open;
  if (!editing.canEdit) {
    return <p className="empty">Change set {changeSet.status}.</p>;
  }
  // Whoever may edit is identified (editing.tsx): they approve the commit, and it names them.
  const approver = editing.person;
  if (approver === undefined) throw new Error("a change set is editable with nobody identified");
  const what = committing(changeSet.operations);
  const blocking = findings.filter((f) => f.status === "open" && f.blocking).length;
  const why =
    blocking > 0
      ? "Resolve the blocking findings first."
      : changeSet.status !== "validated"
        ? "Checking changes…"
        : undefined;
  return (
    <div className="review">
      {what !== "" && <p className="review-summary">Commit writes {what}.</p>}
      {confirming === undefined ? (
        <div className="editor-actions">
          {what !== "" && (
            <button
              type="button"
              className="button primary"
              disabled={editing.busy || why !== undefined}
              aria-describedby={why === undefined ? undefined : "commit-unavailable"}
              onClick={() => setConfirming("commit")}
            >
              Commit…
            </button>
          )}
          <button type="button" className="link-button" onClick={() => setConfirming("discard")}>
            Discard…
          </button>
          {what !== "" && why !== undefined && (
            <p className="support" id="commit-unavailable">
              {why}
            </p>
          )}
        </div>
      ) : (
        <fieldset className="confirm">
          <legend>
            {confirming === "commit"
              ? `Commit these changes as ${approver}? This cannot be undone.`
              : "Discard this change set? It stays in the ledger and cannot be resumed."}
          </legend>
          <div className="editor-actions">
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
          </div>
        </fieldset>
      )}
    </div>
  );
}
