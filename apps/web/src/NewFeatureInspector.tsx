/**
 * A feature drawn in the open change set and not yet committed.
 */
import type { FeatureDetail, NewFeature } from "@epsq/core";
import { faceOf } from "@epsq/schema";
import { useState } from "react";
import { useEditing } from "./editing.tsx";
import { FeatureFindings, FeatureHeader } from "./Inspector.tsx";
import { Chip, IconButton, Section, Sheet, SheetRow } from "./inspector-parts.tsx";
import { Properties } from "./Properties.tsx";
import {
  type Generator,
  generatorOf,
  readBuildingAssemblyInputs,
  readToolInputs,
  shapeRows,
} from "./tool-inputs.ts";
import { planArea } from "./viewport/sketch.ts";

/** Explain when a new piece of a split will be available to inspect. */
export function SplitPieceInspector(props: {
  readonly feature: NewFeature;
  readonly onFrame: () => void;
  readonly onReview: () => void;
}) {
  const { className } = props.feature;
  return (
    <div className="inspector-body">
      <FeatureHeader
        className={className}
        name={undefined}
        title={`New ${faceOf(className).label.toLowerCase()}`}
        actions={
          <IconButton icon="frame" label="Frame it in the 3D view (F)" onClick={props.onFrame} />
        }
      />
      <p className="notice" role="status">
        This piece was created by a split. Its details will be available after you commit the change
        set.
      </p>
      <button type="button" className="link-button" onClick={props.onReview}>
        Review and commit
      </button>
    </div>
  );
}

/**
 * A feature created in the open change set: its attributes, editable as any feature's, and
 * the shape the tool made, which the same tool can reshape. It is in the model once committed.
 */
export function NewFeatureInspector(props: {
  readonly feature: NewFeature;
  readonly contained?: boolean;
  /** Point the 3D view at it. */
  readonly onShow: () => void;
  /** Open the tool that made it on the inputs it was made with. */
  readonly onReshape: (generator: Generator) => Promise<boolean>;
}) {
  const editing = useEditing();
  const [openingShape, setOpeningShape] = useState(false);
  const [shapeProblem, setShapeProblem] = useState(false);
  const { objectid, className } = props.feature;
  const generator =
    editing.open === undefined
      ? undefined
      : generatorOf(editing.open.changeSet.operations, objectid);
  const made = readToolInputs(generator);
  const assembly = readBuildingAssemblyInputs(generator);
  // Nothing of it is in the database yet: every value it has is an edit of the change set.
  const detail: FeatureDetail = {
    id: 0,
    objectid,
    className,
    ancestors: [],
    provenance: {},
    properties: [],
  };
  return (
    <div className="inspector-body">
      <FeatureHeader
        className={className}
        name={undefined}
        title={`New ${faceOf(className).label.toLowerCase()}`}
        actions={<IconButton icon="frame" label="Show it in the 3D view" onClick={props.onShow} />}
        chips={
          <div className="chips">
            <Chip icon="new" tone="draft" title="In the model once the change set is committed">
              New in this change set
            </Chip>
          </div>
        }
      />

      <FeatureFindings objectid={objectid} />
      <Properties detail={detail} onSelect={() => undefined} onNeedChangeSet={() => undefined} />

      <Section
        id="new-shape"
        icon="shape"
        title="Shape"
        explain="What the tool was given. Reshape opens the tool again on these values."
        aside={
          (made !== undefined || assembly !== undefined) &&
          generator !== undefined &&
          editing.canEdit ? (
            <button
              type="button"
              className="button small"
              disabled={editing.busy || openingShape}
              onClick={() => {
                setShapeProblem(false);
                setOpeningShape(true);
                void props.onReshape(generator).then((opened) => {
                  setOpeningShape(false);
                  setShapeProblem(!opened);
                });
              }}
            >
              {assembly === undefined ? "Reshape" : "Continue editing parts"}
            </button>
          ) : undefined
        }
      >
        {shapeProblem && (
          <p className="bar-problem" role="alert">
            Could not open the draft geometry. Try again.
          </p>
        )}
        {props.feature.geometries.length === 0 && props.feature.children.length === 0 ? (
          // A group (ADR-0019): what it is lies in its attributes and members.
          <p className="muted">It has no shape of its own.</p>
        ) : assembly !== undefined ? (
          <p className="support">{props.feature.children.length} parts</p>
        ) : props.contained ? (
          <p className="muted">This part is drawn with its building.</p>
        ) : made === undefined ? (
          <p className="support">
            Shape from {generator?.tool ?? "an import"}. To reshape it, remove it and import or draw
            it again.
          </p>
        ) : (
          <Sheet>
            {shapeRows(made).map(([term, value]) => (
              <SheetRow key={term} term={term} value={value} />
            ))}
            {made.points.length >= 3 && (
              <SheetRow
                term="Outline"
                value={`${planArea(made.points).toFixed(1)} m² · ${made.points.length} corners`}
              />
            )}
          </Sheet>
        )}
        {editing.canEdit && !props.contained && (
          <button
            type="button"
            className="link-button danger-link"
            disabled={editing.busy}
            onClick={() => void editing.revertCreation(objectid)}
          >
            Remove from change set
          </button>
        )}
      </Section>
    </div>
  );
}
