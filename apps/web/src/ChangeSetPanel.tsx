import {
  buildingPartCreations,
  type ChangeSetComparison,
  collectBuildingParts,
  collectCreations,
  collectEdits,
  collectMerges,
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
import { BUILDING_PART_CLASS } from "@epsq/geometry";
import { classLabel, label } from "@epsq/schema";
import { useState } from "react";
import { useResource } from "./api.ts";
import type { FeatureVersion, StoredFinding } from "./api-types.ts";
import { Proposers, StoredValues } from "./compare.tsx";
import { useEditing } from "./editing.tsx";
import { findingLabel } from "./findings.tsx";
import { CityGmlName, Term, useHelp } from "./help.tsx";
import { InputValue } from "./PropertyValues.tsx";
import { ErrorState, Skeleton } from "./states.tsx";

/** The rule that asks for a source; its finding is fixed in the Sources section here. */
const SOURCE_RULE = "provenance.change-set-source";

/**
 * The change set's home (docs/ux/revision-plan.md, R11): what it changes, feature by feature
 * and each undoable; what the checks found, with the fix at hand; its sources; and the review
 * that ends in Commit, the one irreversible act, confirmed inline.
 */
export function ChangeSetPanel(props: {
  readonly onSelectObject: (objectid: string) => void;
  readonly onSelectNew: (objectid: string) => void;
  readonly onCommitted: (versions: readonly FeatureVersion[]) => void;
}) {
  const editing = useEditing();
  const { open } = editing;
  if (open === undefined) {
    return (
      <p className="empty">
        No <Term topic="change-set">change set</Term> is open. Start one from the bar, or from a
        tool or an attribute when you edit: what it changes is listed here, ready to review and
        commit.
      </p>
    );
  }
  return (
    <div className="change-set-panel">
      <Section title="Changes">
        <Changes onSelectObject={props.onSelectObject} onSelectNew={props.onSelectNew} />
      </Section>
      <Section title="Findings">
        <Findings onSelectObject={props.onSelectObject} />
      </Section>
      <Section title="Sources" id="change-set-sources">
        <Sources />
      </Section>
      <Section title="Review and commit" id="change-set-review">
        <Review onCommitted={props.onCommitted} />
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
    <section className="inspector-section" id={props.id}>
      <h3 className="section-title">{props.title}</h3>
      {props.children}
    </section>
  );
}

/** Edits by feature, then new features; each edit and each new feature can be undone here. */
function Changes(props: {
  readonly onSelectObject: (objectid: string) => void;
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
    textures.length === 0
  ) {
    return <p className="empty">Nothing changed yet.</p>;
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
          <li key={`reshape ${feature.objectid}`} className="change">
            <span>
              <button
                type="button"
                className="link-button"
                onClick={() => props.onSelectObject(feature.objectid)}
              >
                {feature.objectid}
              </button>{" "}
              {extensions.has(feature.objectid) ? "→ building parts added" : "→ new shape"}
            </span>
            {editing.canEdit && (
              <button
                type="button"
                className="link-button"
                disabled={editing.busy}
                onClick={() =>
                  void (extensions.has(feature.objectid)
                    ? editing.revertBuildingParts(feature.objectid)
                    : editing.revertReshape(feature.objectid))
                }
              >
                Undo
              </button>
            )}
            {partsList(extensionParts.get(feature.objectid) ?? [])}
          </li>
        ))}
        {splits.map(({ feature, pieces }) => (
          <li key={`split ${feature.objectid}`} className="change">
            <span>
              <button
                type="button"
                className="link-button"
                onClick={() => props.onSelectObject(feature.objectid)}
              >
                {feature.objectid}
              </button>{" "}
              → split, with {pieces.length === 1 ? "a new piece" : `${pieces.length} new pieces`}
            </span>
            {editing.canEdit && (
              <button
                type="button"
                className="link-button"
                disabled={editing.busy}
                onClick={() => void editing.revertSplit(feature.objectid)}
              >
                Undo
              </button>
            )}
          </li>
        ))}
        {merges.map(({ feature, merged }) => (
          <li key={`merge ${feature.objectid}`} className="change">
            <span>
              <button
                type="button"
                className="link-button"
                onClick={() => props.onSelectObject(feature.objectid)}
              >
                {feature.objectid}
              </button>{" "}
              → merged with {merged.join(", ")}, which {merged.length === 1 ? "ends" : "end"}
            </span>
            {editing.canEdit && (
              <button
                type="button"
                className="link-button"
                disabled={editing.busy}
                onClick={() => void editing.revertMerge(feature.objectid)}
              >
                Undo
              </button>
            )}
          </li>
        ))}
        {textures.map(({ objectid, theme, image }) => (
          <li key={`texture ${objectid} ${theme}`} className="change">
            <span>
              <button
                type="button"
                className="link-button"
                onClick={() => props.onSelectObject(objectid)}
              >
                {objectid}
              </button>{" "}
              → texture {image === undefined ? "taken off" : "laid"} in “{theme}”
            </span>
            {editing.canEdit && (
              <button
                type="button"
                className="link-button"
                disabled={editing.busy}
                onClick={() => void editing.revertTexture(objectid, theme)}
              >
                Undo
              </button>
            )}
          </li>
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
            {partsList(
              feature.children.flatMap(({ feature: child }) =>
                child.className === BUILDING_PART_CLASS ? [child] : [],
              ),
            )}
          </li>
        ))}
      </ul>
      {comparison !== undefined && <Proposers proposers={comparison.proposedBy} />}
    </>
  );
}

/** A note that another commit changed the feature after this change set was opened. */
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

/** What committing writes, and the commit itself, confirmed inline; discarding, likewise. */
function Review(props: { readonly onCommitted: (versions: readonly FeatureVersion[]) => void }) {
  const editing = useEditing();
  const [confirming, setConfirming] = useState<"commit" | "discard">();
  const { open } = editing;
  if (open === undefined) return null;
  const { changeSet, findings } = open;
  if (!editing.canEdit) {
    return <p className="empty">This change set is {changeSet.status}; it can no longer change.</p>;
  }
  const what = committing(changeSet.operations);
  const blocking = findings.filter((f) => f.status === "open" && f.blocking).length;
  const why =
    what === ""
      ? "Nothing to commit yet."
      : blocking > 0
        ? `${plural(blocking, "finding")} must be fixed or accepted first.`
        : changeSet.status !== "validated"
          ? "Checking the change set…"
          : undefined;
  return (
    <div className="review">
      <p>
        {what === "" ? "No changes." : `Committing writes ${what}.`}{" "}
        <span className="muted">
          {plural(changeSet.sourceIds.length, "source")} · intent “{changeSet.intent}”
        </span>
      </p>
      {confirming === undefined ? (
        <div className="editor-actions">
          <button
            type="button"
            className="button primary"
            disabled={editing.busy || why !== undefined}
            title={why}
            onClick={() => setConfirming("commit")}
          >
            Commit…
          </button>
          <button type="button" className="link-button" onClick={() => setConfirming("discard")}>
            Discard the change set…
          </button>
          {why !== undefined && <span className="muted">{why}</span>}
        </div>
      ) : (
        <fieldset className="confirm">
          <legend>
            {confirming === "commit"
              ? "Commit these changes? This cannot be undone."
              : "Discard this change set? It cannot be resumed; it stays in the ledger."}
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

/** What a commit would write, in words: "3 features as new versions and 1 new feature". */
export function committing(operations: Parameters<typeof collectEdits>[0]): string {
  const splits = [...collectSplits(operations).values()];
  const merges = [...collectMerges(operations).values()];
  const creations = [...collectCreations(operations).values(), ...splits.flatMap((s) => s.pieces)];
  const createdIds = new Set(creations.flatMap(featureObjectids));
  // A merge's others end in it: no new version of them.
  const ended = new Set(merges.flatMap((m) => m.merged));
  const edited = new Set(
    [
      ...collectEdits(operations).keys(),
      ...collectReshapes(operations).keys(),
      ...collectSplits(operations).keys(),
      ...collectMerges(operations).keys(),
      ...collectTextures(operations).map((t) => t.objectid),
    ].filter((id) => !createdIds.has(id) && !ended.has(id)),
  ).size;
  return [
    edited > 0
      ? `${plural(edited, "feature")} as ${edited === 1 ? "a new version" : "new versions"}`
      : undefined,
    creations.length > 0 ? plural(creations.length, "new feature") : undefined,
    ended.size > 0 ? `the end of ${plural(ended.size, "merged feature")}` : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(" and ");
}

export const plural = (n: number, word: string) =>
  `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

function Findings(props: { readonly onSelectObject: (objectid: string) => void }) {
  const { open } = useEditing();
  if (open === undefined) {
    return (
      <p className="empty">
        Open a <Term topic="change-set">change set</Term>: its edits are checked when you validate
        it, and what the checks notice is listed here as <Term topic="finding">findings</Term>.
      </p>
    );
  }
  // A rejected change set will never be committed: what blocked it no longer matters.
  if (open.changeSet.status === "rejected") {
    return (
      <p className="empty">
        Rejected: nothing in it is committed, so its findings no longer apply.
      </p>
    );
  }
  if (open.findings.length === 0) {
    return (
      <p className="empty">
        {open.changeSet.status === "draft"
          ? "No findings yet: each change is checked as you make it."
          : "No findings."}
      </p>
    );
  }
  return (
    <ul className="finding-list">
      {open.findings.map((f) => (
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
  const editing = useEditing();
  const help = useHelp();
  const [waiving, setWaiving] = useState(false);
  const [reason, setReason] = useState("");
  const canWaive = finding.status === "open" && finding.waivable && editing.canEdit;

  return (
    <li className={`finding severity-${finding.severity} finding-${finding.status}`}>
      <span className="finding-severity">{findingLabel(finding)}</span>
      <span className="finding-message">{finding.message}</span>
      {finding.objectid !== undefined && (
        <button
          type="button"
          className="link-button"
          onClick={() => finding.objectid && props.onSelectObject(finding.objectid)}
        >
          {finding.objectid}
        </button>
      )}
      {finding.ruleId === SOURCE_RULE && editing.canEdit && (
        <button
          type="button"
          className="link-button"
          onClick={() => {
            const sources = document.getElementById("change-set-sources");
            sources?.scrollIntoView({ block: "nearest" });
            sources?.querySelector<HTMLElement>("select, button")?.focus();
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

  if (open === undefined) {
    return (
      <p className="empty">
        Open a change set to say which <Term topic="source">sources</Term> its edits rely on.
      </p>
    );
  }
  if (sources === undefined || sources.status === "loading") return <Skeleton lines={3} />;
  if (sources.status === "error") {
    return <ErrorState what="the sources" message={sources.message} retry={sources.retry} />;
  }
  const all = [...sources.data, ...created.filter((c) => !sources.data.some((s) => s.id === c.id))];
  const linked = all.filter((s) => open.changeSet.sourceIds.includes(s.id));
  const others = all.filter((s) => !open.changeSet.sourceIds.includes(s.id));

  return (
    <div className="sources">
      {linked.length === 0 ? (
        <p className="empty">
          {editing.canEdit
            ? "No sources yet. A change set needs at least one to be committed."
            : "No sources."}
        </p>
      ) : (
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
              aria-label="Add a recorded source"
              value=""
              onChange={(e) => void editing.addSource(e.target.value)}
            >
              <option value="" disabled>
                Add a recorded source…
              </option>
              {others.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.kind})
                </option>
              ))}
            </select>
          )}
          <button type="button" className="button" onClick={() => setAdding(true)}>
            Record a new source…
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
