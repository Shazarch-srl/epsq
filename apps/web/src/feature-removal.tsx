import { collectRemovals, type FeatureDetail, type PropertyValue } from "@epsq/core";
import { classLabel } from "@epsq/schema";
import { useEffect, useRef, useState } from "react";
import { usePublishCommands } from "./commands.tsx";
import { editRefusal, useEditing } from "./editing.tsx";
import { Icon } from "./icons.tsx";

/** Propose or undo the removal of the selected current top-level feature. */
export function FeatureRemoval(props: {
  readonly detail: FeatureDetail;
  readonly onNeedChangeSet: (purpose: string, then: () => void) => void;
}) {
  const { detail, onNeedChangeSet } = props;
  const editing = useEditing();
  const [confirming, setConfirming] = useState(false);
  const confirmation = useRef<HTMLParagraphElement>(null);
  const eligible =
    detail.isTopLevel === true &&
    detail.ancestors.length === 0 &&
    detail.provenance.terminationDate === undefined;
  const pending =
    editing.canEdit &&
    collectRemovals(editing.open?.changeSet.operations ?? []).has(detail.objectid);
  const showConfirmation = confirming && editing.canEdit && !pending;
  useEffect(() => {
    // The command bar can open this while the foot of the inspector is out of view.
    if (showConfirmation) confirmation.current?.focus();
  }, [showConfirmation]);
  const unavailable = editing.busy
    ? "Wait for the current edit."
    : editRefusal(editing, "a removal");
  const name = pending ? "Undo proposed removal" : "Remove from model…";
  const run = () => {
    if (pending) void editing.revertRemoval(detail.objectid);
    else if (editing.canEdit) setConfirming(true);
    else onNeedChangeSet("A feature removal", () => setConfirming(true));
  };
  const icon = pending ? "undo" : "remove";
  const menu = { place: "remove", label: pending ? "Undo removal" : "Remove…" } as const;
  usePublishCommands("feature-removal", eligible ? [{ name, icon, menu, run, unavailable }] : []);
  if (!eligible) return null;
  const contained = pending || confirming ? containedClasses(detail.properties) : [];

  return (
    <div className="feature-removal">
      {pending ? (
        <p className="notice" role="status">
          This feature and everything it contains will be removed at commit.
        </p>
      ) : showConfirmation ? (
        <p className="notice" ref={confirmation} tabIndex={-1}>
          Remove this feature and everything it contains? Their history will stay available.
        </p>
      ) : null}
      {contained.length > 0 && <p className="muted">Contains {contained.join(", ")}.</p>}
      <div className="editor-actions">
        {showConfirmation ? (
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
            className="button feature-removal-action"
            disabled={unavailable !== undefined}
            title={unavailable}
            onClick={run}
          >
            <Icon name={icon} size={16} />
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
