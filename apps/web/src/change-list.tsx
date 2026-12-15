/**
 * The open change set's changes (docs/ux/guidelines.md): one row each, with an icon for what
 * kind of change it is, the feature it changes, what happens to it, and Undo at the row's end.
 * Edited properties are listed under their feature, each with its own Undo.
 */
import {
  buildingPartCreations,
  type ChangeSetComparison,
  collectBuildingParts,
  collectClassChanges,
  collectCreations,
  collectMerges,
  collectPropertyEdits,
  collectRemovals,
  collectReshapes,
  collectSplits,
  collectTextures,
  type FeatureVersionRecord,
  featureObjectids,
  NAME_PROPERTY,
  type NewFeature,
  type PropertyInput,
} from "@epsq/core";
import { containedFeatures } from "@epsq/geometry";
import { classLabel, label } from "@epsq/schema";
import type { ReactNode } from "react";
import { useResource } from "./api.ts";
import { Proposers, StoredValues } from "./compare.tsx";
import { useEditing } from "./editing.tsx";
import { CityGmlName } from "./help.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { IconButton } from "./inspector-parts.tsx";
import { InputValue } from "./PropertyValues.tsx";

type Operations = Parameters<typeof collectPropertyEdits>[0];

/** The change set's changes, sorted out of its operations once for the list and its count. */
function changesOf(operations: Operations) {
  const creations = [...collectCreations(operations).values()];
  const splits = [...collectSplits(operations).values()];
  const extensions = collectBuildingParts(operations);
  const createdIds = new Set(
    [
      ...creations,
      ...splits.flatMap((s) => s.pieces),
      ...[...extensions.values()].flatMap(buildingPartCreations),
    ].flatMap(featureObjectids),
  );
  const properties = collectPropertyEdits(operations);
  return {
    creations,
    splits,
    extensions,
    properties,
    // Properties of features the change set makes are part of making them.
    edits: [...properties].filter(([objectid]) => !createdIds.has(objectid)),
    reshapes: [...collectReshapes(operations).values()],
    merges: [...collectMerges(operations).values()],
    textures: collectTextures(operations),
    removals: [...collectRemovals(operations).values()],
    classChanges: [...collectClassChanges(operations).values()],
  };
}

/**
 * How many changes the change set makes: each property edited and each feature added,
 * reshaped, split, merged, given another class or removed, and each texture laid or taken off.
 */
export function changeCount(operations: Operations): number {
  const c = changesOf(operations);
  return (
    c.creations.length +
    c.reshapes.length +
    c.splits.length +
    c.merges.length +
    c.removals.length +
    c.textures.length +
    c.classChanges.length +
    c.edits.reduce((n, [, properties]) => n + properties.size, 0)
  );
}

/** The list of changes, edits by feature first, then other changes, then new features. */
export function ChangeList(props: {
  readonly onSelectObject: (objectid: string, version?: number) => void;
  readonly onSelectNew: (objectid: string) => void;
}) {
  const editing = useEditing();
  const { open, registry } = editing;
  // Every append adds operations and every commit bumps dataVersion: either reads it again.
  const compared = useResource<ChangeSetComparison>(
    open === undefined ? null : `/change-sets/${open.changeSet.id}/comparison`,
    "Comparing with the model",
    editing.dataVersion + (open?.changeSet.operations.length ?? 0),
  );
  if (open === undefined) return null;
  const c = changesOf(open.changeSet.operations);
  if (changeCount(open.changeSet.operations) === 0) {
    return <p className="empty">No changes yet. Edit a feature, or add one, to start.</p>;
  }
  // A new feature reads by the name it was given, when it has one.
  const nameOf = (objectid: string) => {
    const name = c.properties.get(objectid)?.get(NAME_PROPERTY)?.values[0]?.value;
    return name === undefined ? undefined : String(name);
  };
  const partsList = (parts: readonly NewFeature[]) =>
    parts.length === 0 ? null : (
      <ul className="change-parts">
        {parts.map((part, i) => (
          <li key={part.objectid}>
            <button
              type="button"
              className="link-button"
              onClick={() => props.onSelectNew(part.objectid)}
            >
              {nameOf(part.objectid) ?? `Building part ${i + 1}`}
            </button>
          </li>
        ))}
      </ul>
    );
  const comparison = compared?.status === "ok" ? compared.data : undefined;
  const featureOf = (objectid: string) => comparison?.features.find((f) => f.objectid === objectid);
  const values = (property: string, list: readonly PropertyInput[]) =>
    list.length === 0 ? (
      <span className="muted">removed</span>
    ) : (
      list.map((value, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: draft values have no identity.
        <InputValue key={i} value={value} registry={registry} top={property} />
      ))
    );
  return (
    <>
      <ul className="change-list">
        {c.edits.map(([objectid, properties]) => (
          <li key={objectid} className="change-row">
            <Icon name="edit" size={16} />
            <div className="change-text">
              <button
                type="button"
                className="link-button change-feature"
                onClick={() => props.onSelectObject(objectid)}
              >
                {objectid}
              </button>
              <ChangedSince since={featureOf(objectid)?.since} />
              <ul className="change-properties">
                {[...properties].map(([property, edit]) => {
                  const was = featureOf(objectid)?.properties.find((p) => p.property === property);
                  return (
                    <li key={property} className="change-row">
                      <div className="change-text">
                        <span>
                          <span className="change-property">{label(property)}</span>{" "}
                          {was !== undefined && (
                            <>
                              <StoredValues values={was.opened} /> →{" "}
                            </>
                          )}
                          {values(property, edit.values)}
                        </span>
                        {edit.evidence !== undefined && (
                          <span className="change-evidence">Evidence: {edit.evidence}</span>
                        )}
                        {was?.now !== undefined && (
                          <span className="change-since">
                            Now <StoredValues values={was.now} />, from a later commit: yours
                            replaces it.
                          </span>
                        )}
                      </div>
                      <Undo
                        label={`Undo ${label(property).toLowerCase()} of ${objectid}`}
                        onUndo={() => editing.revertProperty([objectid], property)}
                      />
                    </li>
                  );
                })}
              </ul>
            </div>
          </li>
        ))}
        {c.reshapes.map((feature) => {
          const extended = c.extensions.get(feature.objectid);
          return (
            <Change
              key={`reshape ${feature.objectid}`}
              icon={extended === undefined ? "shape" : "building-part"}
              subject={feature.objectid}
              onSelect={() => props.onSelectObject(feature.objectid)}
              what={extended === undefined ? "New shape" : "Building parts added"}
              onUndo={() =>
                extended === undefined
                  ? editing.revertReshape(feature.objectid)
                  : editing.revertBuildingParts(feature.objectid)
              }
            >
              {extended !== undefined && partsList(buildingPartCreations(extended))}
            </Change>
          );
        })}
        {c.splits.map(({ feature, pieces }) => (
          <Change
            key={`split ${feature.objectid}`}
            icon="split"
            subject={feature.objectid}
            onSelect={() => props.onSelectObject(feature.objectid)}
            what={`Split, with ${pieces.length === 1 ? "a new piece" : `${pieces.length} new pieces`}`}
            onUndo={() => editing.revertSplit(feature.objectid)}
          />
        ))}
        {c.merges.map(({ feature, merged }) => (
          <Change
            key={`merge ${feature.objectid}`}
            icon="merge"
            subject={feature.objectid}
            onSelect={() => props.onSelectObject(feature.objectid)}
            what={`Merged with ${merged.join(", ")}, which ${merged.length === 1 ? "ends" : "end"}`}
            onUndo={() => editing.revertMerge(feature.objectid)}
          />
        ))}
        {c.textures.map(({ objectid, theme, image }) => (
          <Change
            key={`texture ${objectid} ${theme}`}
            icon="facade-image"
            subject={objectid}
            onSelect={() => props.onSelectObject(objectid)}
            what={`Texture ${image === undefined ? "taken off" : "laid"} in “${theme}”`}
            onUndo={() => editing.revertTexture(objectid, theme)}
          />
        ))}
        {c.classChanges.map(({ objectid, className, dropped }) => (
          <Change
            key={`class ${objectid}`}
            icon="class-change"
            subject={objectid}
            onSelect={() => props.onSelectObject(objectid)}
            what={`Ends, and a new ${classLabel(className).toLowerCase()} takes its place${dropped.length === 0 ? "" : `, without the ${new Intl.ListFormat("en").format(dropped.map((d) => label(d).toLowerCase()))} of its former class`}`}
            onUndo={() => editing.revertClassChange(objectid)}
          />
        ))}
        {c.removals.map(({ objectid, baseVersion }) => (
          <Change
            key={`removal ${objectid}`}
            icon="remove"
            subject={objectid}
            onSelect={() => props.onSelectObject(objectid, baseVersion)}
            what={editing.canEdit ? "Will be removed with everything it contains" : "Removed"}
            onUndo={() => editing.revertRemoval(objectid)}
          />
        ))}
        {c.creations.map((feature) => {
          const name = nameOf(feature.objectid);
          const kind = `New ${classLabel(feature.className).toLowerCase()}`;
          return (
            <Change
              key={feature.objectid}
              icon="new"
              subject={name ?? kind}
              onSelect={() => props.onSelectNew(feature.objectid)}
              what={
                <>
                  {name === undefined ? "" : `${kind} `}
                  <CityGmlName name={feature.className} />
                </>
              }
              undoLabel={`Remove ${name ?? kind.toLowerCase()}`}
              onUndo={() => editing.revertCreation(feature.objectid)}
            >
              {partsList(containedFeatures(feature))}
            </Change>
          );
        })}
      </ul>
      {comparison !== undefined && <Proposers proposers={comparison.proposedBy} />}
    </>
  );
}

/** A row of the list: what kind of change, the feature, what happens to it, and Undo. */
function Change(props: {
  readonly icon: IconName;
  /** The feature by objectid, or a new one by its name. */
  readonly subject: string;
  readonly onSelect: () => void;
  readonly what: ReactNode;
  /** The Undo button's name; "Undo the change to <subject>" otherwise. */
  readonly undoLabel?: string;
  readonly onUndo: () => Promise<boolean>;
  readonly children?: ReactNode;
}) {
  return (
    <li className="change-row">
      <Icon name={props.icon} size={16} />
      <div className="change-text">
        <button type="button" className="link-button change-feature" onClick={props.onSelect}>
          {props.subject}
        </button>
        <span className="change-what">{props.what}</span>
        {props.children}
      </div>
      <Undo
        label={props.undoLabel ?? `Undo the change to ${props.subject}`}
        onUndo={props.onUndo}
      />
    </li>
  );
}

/** Undo for one change, while the change set can be edited. */
function Undo(props: { readonly label: string; readonly onUndo: () => Promise<boolean> }) {
  const editing = useEditing();
  if (!editing.canEdit) return null;
  return (
    <IconButton
      icon="undo"
      label={props.label}
      disabled={editing.busy}
      onClick={() => void props.onUndo()}
    />
  );
}

/** A note that another commit changed the feature after this change set was opened. */
function ChangedSince(props: { readonly since: FeatureVersionRecord | undefined }) {
  const { since } = props;
  if (since === undefined) return null;
  return (
    <span className="change-since">
      Changed since this change set was opened
      {since.changeSet === undefined
        ? ", outside EPSq"
        : `: “${since.changeSet.intent}”, committed by ${since.changeSet.committedBy}`}
      {since.creationDate !== undefined && ` on ${dateFormat.format(new Date(since.creationDate))}`}
      .
    </span>
  );
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
