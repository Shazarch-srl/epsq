import {
  buildingPartCreations,
  type ChangeSetComparison,
  collectBuildingParts,
  collectClassChanges,
  collectCreations,
  collectEdits,
  collectMerges,
  collectRemovals,
  collectReshapes,
  collectSplits,
  collectTextures,
  type FeatureVersionRecord,
  featureObjectids,
  NAME_PROPERTY,
  type NewFeature,
  type PropertyInput,
  type Source,
  type SourceKind,
} from "@epsq/core";
import { containedFeatures } from "@epsq/geometry";
import { classLabel, label } from "@epsq/schema";
import { type ReactNode, useState } from "react";
import { useResource } from "./api.ts";
import type { FeatureVersion, StoredFinding } from "./api-types.ts";
import { ChangeSetReview } from "./ChangeSetReview.tsx";
import { Proposers, StoredValues } from "./compare.tsx";
import { useEditing } from "./editing.tsx";
import { findingLabel } from "./findings.tsx";
import { CityGmlName, useHelp } from "./help.tsx";
import { InputValue } from "./PropertyValues.tsx";
import { ErrorState, Skeleton } from "./states.tsx";

/** The rule that asks for a source; its finding is fixed in the Sources section here. */
const SOURCE_RULE = "provenance.change-set-source";
const missingSource = (finding: StoredFinding) =>
  finding.ruleId === SOURCE_RULE && finding.status === "open";

/**
 * The change set's home (docs/ux/revision-plan.md, R11): what it changes, feature by feature
 * and each undoable; what the checks found, with the fix at hand; its sources; and the review
 * that ends in Commit, the one irreversible act, confirmed inline.
 */
export function ChangeSetPanel(props: {
  readonly onSelectObject: (objectid: string, version?: number) => void;
  readonly onSelectNew: (objectid: string) => void;
  readonly onCommitted: (versions: readonly FeatureVersion[]) => void;
}) {
  const editing = useEditing();
  const { open } = editing;
  if (open === undefined) {
    return <p className="empty">No change set open. Start or resume one from the top bar.</p>;
  }
  return (
    <div className="change-set-panel">
      <Section title="Changes">
        <Changes onSelectObject={props.onSelectObject} onSelectNew={props.onSelectNew} />
      </Section>
      {open.changeSet.status !== "rejected" && (
        <Section title="Findings">
          <Findings findings={open.findings} onSelectObject={props.onSelectObject} />
        </Section>
      )}
      <Section title="Sources" id="change-set-sources">
        <Sources />
      </Section>
      <Section title="Review and commit" id="change-set-review">
        <ChangeSetReview onCommitted={props.onCommitted} />
      </Section>
    </div>
  );
}

function Section(props: {
  readonly title: string;
  readonly id?: string;
  readonly children: React.ReactNode;
}) {
  return (
    <section
      className="inspector-section"
      id={props.id}
      tabIndex={props.id === undefined ? undefined : -1}
    >
      <h3 className="section-title">{props.title}</h3>
      {props.children}
    </section>
  );
}

/** Edits by feature, then new features; each edit and each new feature can be undone here. */
function Changes(props: {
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
  const { operations } = open.changeSet;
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
  const allEdits = collectEdits(operations);
  const edits = [...allEdits].filter(([objectid]) => !createdIds.has(objectid));
  // A new feature reads by the name it was given, when it has one.
  const nameOf = (objectid: string) => allEdits.get(objectid)?.get(NAME_PROPERTY)?.[0]?.value;
  const reshapes = [...collectReshapes(operations).values()];
  const merges = [...collectMerges(operations).values()];
  const textures = collectTextures(operations);
  const removals = [...collectRemovals(operations).values()];
  const classChanges = [...collectClassChanges(operations).values()];
  const partsList = (parts: readonly NewFeature[]) =>
    parts.length === 0 ? null : (
      <ul>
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
  const extensionParts = new Map(
    [...extensions].map(([id, extension]) => [id, buildingPartCreations(extension)]),
  );
  const comparison = compared?.status === "ok" ? compared.data : undefined;
  const featureOf = (objectid: string) => comparison?.features.find((f) => f.objectid === objectid);
  if (
    edits.length === 0 &&
    creations.length === 0 &&
    reshapes.length === 0 &&
    splits.length === 0 &&
    merges.length === 0 &&
    textures.length === 0 &&
    classChanges.length === 0 &&
    removals.length === 0
  ) {
    return <p className="empty">No changes yet.</p>;
  }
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
        {edits.map(([objectid, properties]) => (
          <li key={objectid}>
            <button
              type="button"
              className="link-button"
              onClick={() => props.onSelectObject(objectid)}
            >
              {objectid}
            </button>
            <ChangedSince since={featureOf(objectid)?.since} />
            <ul>
              {[...properties].map(([property, list]) => {
                const was = featureOf(objectid)?.properties.find((p) => p.property === property);
                return (
                  <li key={property} className="change">
                    <span>
                      {label(property)}
                      {was === undefined ? (
                        " → "
                      ) : (
                        <>
                          : <StoredValues values={was.opened} /> →{" "}
                        </>
                      )}
                      {values(property, list)}
                    </span>
                    {was?.now !== undefined && (
                      <span className="change-since">
                        Now <StoredValues values={was.now} />, from a later commit: yours replaces
                        it.
                      </span>
                    )}
                    {editing.canEdit && (
                      <button
                        type="button"
                        className="link-button"
                        disabled={editing.busy}
                        onClick={() => void editing.revertProperty([objectid], property)}
                      >
                        Undo
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
        {reshapes.map((feature) => (
          <Change
            key={`reshape ${feature.objectid}`}
            objectid={feature.objectid}
            what={extensions.has(feature.objectid) ? "building parts added" : "new shape"}
            onSelect={props.onSelectObject}
            onUndo={() =>
              extensions.has(feature.objectid)
                ? editing.revertBuildingParts(feature.objectid)
                : editing.revertReshape(feature.objectid)
            }
          >
            {partsList(extensionParts.get(feature.objectid) ?? [])}
          </Change>
        ))}
        {splits.map(({ feature, pieces }) => (
          <Change
            key={`split ${feature.objectid}`}
            objectid={feature.objectid}
            what={`split, with ${pieces.length === 1 ? "a new piece" : `${pieces.length} new pieces`}`}
            onSelect={props.onSelectObject}
            onUndo={() => editing.revertSplit(feature.objectid)}
          />
        ))}
        {merges.map(({ feature, merged }) => (
          <Change
            key={`merge ${feature.objectid}`}
            objectid={feature.objectid}
            what={`merged with ${merged.join(", ")}, which ${merged.length === 1 ? "ends" : "end"}`}
            onSelect={props.onSelectObject}
            onUndo={() => editing.revertMerge(feature.objectid)}
          />
        ))}
        {textures.map(({ objectid, theme, image }) => (
          <Change
            key={`texture ${objectid} ${theme}`}
            objectid={objectid}
            what={`texture ${image === undefined ? "taken off" : "laid"} in “${theme}”`}
            onSelect={props.onSelectObject}
            onUndo={() => editing.revertTexture(objectid, theme)}
          />
        ))}
        {classChanges.map(({ objectid, className, dropped }) => (
          <Change
            key={`class ${objectid}`}
            objectid={objectid}
            what={`ends, and a new ${classLabel(className).toLowerCase()} takes its place${dropped.length === 0 ? "" : `, without the ${new Intl.ListFormat("en").format(dropped.map((d) => label(d).toLowerCase()))} of its former class`}`}
            onSelect={props.onSelectObject}
            onUndo={() => editing.revertClassChange(objectid)}
          />
        ))}
        {removals.map(({ objectid, baseVersion }) => (
          <Change
            key={`removal ${objectid}`}
            objectid={objectid}
            what={editing.canEdit ? "will be removed with everything it contains" : "removed"}
            onSelect={(id) => props.onSelectObject(id, baseVersion)}
            onUndo={() => editing.revertRemoval(objectid)}
          />
        ))}
        {creations.map((feature) => (
          <li key={feature.objectid} className="change">
            <span>
              <button
                type="button"
                className="link-button"
                onClick={() => props.onSelectNew(feature.objectid)}
              >
                New {classLabel(feature.className).toLowerCase()}
                {nameOf(feature.objectid) !== undefined && ` “${nameOf(feature.objectid)}”`}
              </button>{" "}
              <CityGmlName name={feature.className} />
            </span>
            {editing.canEdit && (
              <button
                type="button"
                className="link-button"
                disabled={editing.busy}
                onClick={() => void editing.revertCreation(feature.objectid)}
              >
                Remove
              </button>
            )}
            {partsList(containedFeatures(feature))}
          </li>
        ))}
      </ul>
      {comparison !== undefined && <Proposers proposers={comparison.proposedBy} />}
    </>
  );
}

/** A note that another commit changed the feature after this change set was opened. */
/** A change to a current feature in the list: the feature, what happens to it, and Undo. */
function Change(props: {
  readonly objectid: string;
  readonly what: string;
  readonly onSelect: (objectid: string) => void;
  readonly onUndo: () => Promise<boolean>;
  readonly children?: ReactNode;
}) {
  const editing = useEditing();
  return (
    <li className="change">
      <span>
        <button
          type="button"
          className="link-button"
          onClick={() => props.onSelect(props.objectid)}
        >
          {props.objectid}
        </button>{" "}
        → {props.what}
      </span>
      {editing.canEdit && (
        <button
          type="button"
          className="link-button"
          disabled={editing.busy}
          onClick={() => void props.onUndo()}
        >
          Undo
        </button>
      )}
      {props.children}
    </li>
  );
}

function ChangedSince(props: { readonly since: FeatureVersionRecord | undefined }) {
  const { since } = props;
  if (since === undefined) return null;
  return (
    <p className="change-since">
      Changed since this change set was opened
      {since.changeSet === undefined
        ? ", outside EPSq"
        : `: “${since.changeSet.intent}”, committed by ${since.changeSet.committedBy}`}
      {since.creationDate !== undefined && ` on ${dateFormat.format(new Date(since.creationDate))}`}
      .
    </p>
  );
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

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
          onClick={() => {
            const sources = document.getElementById("change-set-sources");
            sources?.scrollIntoView({ block: "nearest" });
            (sources?.querySelector<HTMLElement>("select, input, button") ?? sources)?.focus();
          }}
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

const KINDS: readonly SourceKind[] = ["survey", "dataset", "import", "derived", "manual"];

/** Evidence for the open change set: pick a recorded source or record a new one. */
function Sources() {
  const editing = useEditing();
  const sources = useResource<Source[]>("/sources", "Loading sources", editing.dataVersion);
  const [created, setCreated] = useState<Source[]>([]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ kind: "survey" as SourceKind, title: "", uri: "" });
  const { open } = editing;

  if (open === undefined) return null;
  if (sources === undefined || sources.status === "loading") return <Skeleton lines={3} />;
  if (sources.status === "error") {
    return <ErrorState what="the sources" message={sources.message} retry={sources.retry} />;
  }
  const all = [...sources.data, ...created.filter((c) => !sources.data.some((s) => s.id === c.id))];
  const linked = all.filter((s) => open.changeSet.sourceIds.includes(s.id));
  const others = all.filter((s) => !open.changeSet.sourceIds.includes(s.id));
  const sourceFinding = open.findings.some(missingSource);

  return (
    <div className="sources">
      {linked.length === 0 && (!sourceFinding || open.changeSet.status === "rejected") && (
        <p className="empty">No sources.</p>
      )}
      {linked.length > 0 && (
        <ul className="source-list">
          {linked.map((s) => (
            <li key={s.id}>
              <span className="muted">{s.kind}</span> {s.title}
              {s.uri !== undefined && <code className="muted"> {s.uri}</code>}
            </li>
          ))}
        </ul>
      )}
      {editing.canEdit && !adding && (
        <div className="inline-form">
          {others.length > 0 && (
            <select
              className="input"
              aria-label="Add existing source"
              value=""
              onChange={(e) => void editing.addSource(e.target.value)}
            >
              <option value="" disabled>
                Add existing source…
              </option>
              {others.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.kind})
                </option>
              ))}
            </select>
          )}
          <button type="button" className="button" onClick={() => setAdding(true)}>
            Record new source…
          </button>
        </div>
      )}
      {adding && (
        <form
          className="inline-form"
          onSubmit={async (event) => {
            event.preventDefault();
            const source = await editing.createSource({
              kind: draft.kind,
              title: draft.title,
              ...(draft.uri.trim() === "" ? {} : { uri: draft.uri.trim() }),
            });
            if (source === undefined) return;
            setCreated([...created, source]);
            if (await editing.addSource(source.id)) {
              setAdding(false);
              setDraft({ ...draft, title: "", uri: "" });
            }
          }}
        >
          <select
            className="input"
            aria-label="Kind of source"
            value={draft.kind}
            onChange={(e) => setDraft({ ...draft, kind: e.target.value as SourceKind })}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <input
            className="input"
            aria-label="Title"
            placeholder="Title, e.g. Site visit 3 Dec 2026"
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            required
            // biome-ignore lint/a11y/noAutofocus: the title is the first thing to fill in.
            autoFocus
          />
          <input
            className="input"
            aria-label="Link (optional)"
            placeholder="Link (optional)"
            value={draft.uri}
            onChange={(e) => setDraft({ ...draft, uri: e.target.value })}
          />
          <button type="submit" className="button primary" disabled={editing.busy}>
            Add source
          </button>
          <button type="button" className="button" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </form>
      )}
    </div>
  );
}
