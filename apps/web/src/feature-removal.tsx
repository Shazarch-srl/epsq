import { collectRemovals, type FeatureDetail, type PropertyValue } from "@epsq/core";
import { classLabel } from "@epsq/schema";
import { useState } from "react";
import { usePublishCommands } from "./commands.tsx";
import { editRefusal, useEditing } from "./editing.tsx";

/** Propose or undo the removal of the selected current top-level feature. */
export function FeatureRemoval(props: {
  readonly detail: FeatureDetail;
  readonly onNeedChangeSet: (purpose: string, then: () => void) => void;
}) {
  const { detail, onNeedChangeSet } = props;
  const editing = useEditing();
  const [confirming, setConfirming] = useState(false);
  const eligible =
    detail.isTopLevel === true &&
    detail.ancestors.length === 0 &&
    detail.provenance.terminationDate === undefined;
  const pending =
    editing.canEdit &&
    collectRemovals(editing.open?.changeSet.operations ?? []).has(detail.objectid);
  const unavailable = editing.busy
    ? "Wait for the current edit."
    : editRefusal(editing, "a removal");
  const name = pending ? "Undo proposed removal" : "Remove from model…";
  const run = () => {
    if (pending) void editing.revertRemoval(detail.objectid);
    else if (editing.canEdit) setConfirming(true);
    else onNeedChangeSet("A feature removal", () => setConfirming(true));
  };
  usePublishCommands("feature-removal", eligible ? [{ name, run, unavailable }] : []);
  if (!eligible) return null;
  const contained = pending || confirming ? containedClasses(detail.properties) : [];

  return (
    <div className="inspector-section">
      {pending ? (
        <p className="notice" role="status">
          This feature and everything it contains will be removed at commit.
        </p>
      ) : confirming && editing.canEdit ? (
        <p className="notice">
          Remove this feature and everything it contains? Their history will stay available.
        </p>
      ) : null}
      {contained.length > 0 && <p className="muted">Contains {contained.join(", ")}.</p>}
      <div className="editor-actions">
        {confirming && editing.canEdit && !pending ? (
          <>
            <button
              type="button"
              className="button"
              disabled={unavailable !== undefined}
              onClick={async () => {
                if (
                  await editing.removeFeature({ objectid: detail.objectid, baseVersion: detail.id })
                ) {
                  setConfirming(false);
                }
              }}
            >
              Propose removal
            </button>
            <button type="button" className="link-button" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            className="link-button"
            disabled={unavailable !== undefined}
            title={unavailable}
            onClick={run}
          >
            {name}
          </button>
        )}
      </div>
    </div>
  );
}

/** The classes of the features directly contained by the selection. */
function containedClasses(values: readonly PropertyValue[]): string[] {
  const counts = new Map<string, number>();
  const visit = (value: PropertyValue) => {
    const ref = value.reference;
    if (ref?.kind === "feature" && ref.relation === "contains") {
      const name = classLabel(ref.feature.className).toLowerCase();
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    value.children.forEach(visit);
  };
  values.forEach(visit);
  return [...counts].map(([name, count]) => `${count} × ${name}`);
}
