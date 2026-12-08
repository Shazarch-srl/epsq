import {
  collectEdits,
  type Envelope,
  type FeatureDetail,
  type FeatureProvenance,
  type FeatureSummary,
  type FeatureVersionRecord,
  MAX_OBJECTIDS,
  NAME_PROPERTY,
  type NewFeature,
  type PropertyInput,
  type PropertyValue,
  valueOrigin,
} from "@epsq/core";
import { classLabel, faceOf, label, moduleFace, unitSymbol } from "@epsq/schema";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useBeginActivity, useTrackActivity } from "./activity.tsx";
import { get, type Resource, type Sent, send, useResource } from "./api.ts";
import type {
  ClassPropertyView,
  DefectLines,
  GeometryCheck,
  RequirementCount,
  StoredFinding,
} from "./api-types.ts";
import type { Member } from "./Completeness.tsx";
import { type Editing, type FormRegistry, useEditing } from "./editing.tsx";
import { FacadeImages } from "./FacadeImages.tsx";
import { ClassTile, StandardLink } from "./face.tsx";
import { findingLabel, propertyOf, useOpenFindings, worst } from "./findings.tsx";
import { CityGmlName, Term, useHelp, useOptionLabel } from "./help.tsx";
import { Icon } from "./icons.tsx";
import { Chip, IconButton, Section, Sheet, SheetRow } from "./inspector-parts.tsx";
import { PropertyEditor } from "./PropertyEditor.tsx";
import { ErrorState, Skeleton } from "./states.tsx";
import {
  type Generator,
  generatorOf,
  readBuildingAssemblyInputs,
  readToolInputs,
  shapeRows,
} from "./tool-inputs.ts";
import { Versions } from "./Versions.tsx";
import { planArea } from "./viewport/sketch.ts";

/**
 * One feature (docs/ux/revision-plan-2.md, R16): a header card that says what it is and what it
 * belongs to, then sections that fold — about its class, its findings, its attributes, the data
 * provider's attributes, its structure and shape, its history. Properties come from the
 * registry (ADR-0002); which are attributes, parts or shapes is told by the stored data.
 */
export function Inspector(props: {
  /** The selected feature; undefined when nothing is selected. */
  readonly feature: Resource<FeatureDetail> | undefined;
  readonly onSelect: (id: number) => void;
  /** Select several features at once, e.g. the roofs of a part. */
  readonly onSelectMany: (members: readonly Member[]) => void;
  /** Show the current version of a feature, by objectid. */
  readonly onShowCurrent: (objectid: string) => void;
  /** Show where a defect in a stored shape is in the 3D view; empty clears it. */
  readonly onShowDefect: (at: DefectLines) => void;
  /** No change set is open: ask for one in place, then go on with `then`. */
  readonly onNeedChangeSet: (purpose: string, then: () => void) => void;
  /** Point the 3D view at the selection. */
  readonly onFrame: () => void;
}) {
  const { feature } = props;

  if (feature === undefined) {
    return (
      <div className="inspector-empty">
        <p className="empty">
          Select a feature in the 3D view or in the model to see what it is, what it is made of and
          where its values come from.
        </p>
        <p className="empty">Shift+click adds to the selection, to edit several at once.</p>
      </div>
    );
  }
  if (feature.status === "loading") return <Skeleton lines={8} />;
  if (feature.status === "error") {
    return <ErrorState what="this feature" message={feature.message} retry={feature.retry} />;
  }

  const detail = feature.data;
  return (
    <div className="inspector-body">
      <FeatureHeader
        className={detail.className}
        name={detail.name}
        objectid={detail.objectid}
        ancestors={detail.ancestors}
        onSelect={props.onSelect}
        actions={
          <>
            <IconButton icon="frame" label="Frame it in the 3D view (F)" onClick={props.onFrame} />
            <IconButton
              icon="link"
              label="Copy a link to it"
              onClick={() => void navigator.clipboard?.writeText(window.location.href)}
            />
          </>
        }
        chips={<StatusChips detail={detail} />}
      />

      {detail.provenance.terminationDate !== undefined && (
        <p className="notice" role="note">
          This is an earlier <Term topic="version">version</Term>, replaced on{" "}
          {formatDate(detail.provenance.terminationDate)}.{" "}
          <button
            type="button"
            className="link-button"
            onClick={() => props.onShowCurrent(detail.objectid)}
          >
            Show the current version
          </button>
        </p>
      )}

      <AboutClass className={detail.className} description={detail.classDescription} />
      <FeatureFindings objectid={detail.objectid} />
      <Properties
        detail={detail}
        onSelect={props.onSelect}
        onSelectMany={props.onSelectMany}
        onNeedChangeSet={props.onNeedChangeSet}
        onLocate={props.onShowCurrent}
        onShowDefect={props.onShowDefect}
      />

      <Section
        id="history"
        icon="history"
        title="History"
        open={false}
        explain={
          <>
            Committing never overwrites: each change leaves a <Term topic="version">version</Term>{" "}
            with who made it, why and from what.
          </>
        }
      >
        <Provenance provenance={detail.provenance} />
        <Versions objectid={detail.objectid} onSelect={props.onSelect} />
        <Sheet>
          <SheetRow
            term="Object ID"
            hint="Stays the same across versions"
            value={<code>{detail.objectid}</code>}
            actions={<CopyButton text={detail.objectid} what="the object ID" />}
          />
          {detail.identifier !== undefined && (
            <SheetRow
              term="Identifier"
              value={<code>{detail.identifier}</code>}
              actions={<CopyButton text={detail.identifier} what="the identifier" />}
            />
          )}
        </Sheet>
      </Section>
    </div>
  );
}

/**
 * What is selected, at a glance: the class's face, the name (or what it is when it has none),
 * what contains it, actions, and status chips.
 */
function FeatureHeader(props: {
  readonly className: string;
  readonly name: string | undefined;
  /** Secondary line under the name, such as the object ID. */
  readonly objectid?: string;
  readonly title?: string;
  /** What contains the feature, outermost first. */
  readonly ancestors?: readonly FeatureSummary[] | undefined;
  readonly onSelect?: (id: number) => void;
  readonly actions?: ReactNode;
  readonly chips?: ReactNode;
}) {
  const face = faceOf(props.className);
  const { ancestors = [], onSelect } = props;
  return (
    <header className="feature-card" data-module={face.colour}>
      {ancestors.length > 0 && onSelect !== undefined && (
        <nav className="breadcrumb" aria-label="Part of">
          <span className="muted">Part of</span>
          <ol>
            {ancestors.map((ancestor) => (
              <li key={ancestor.id}>
                <button
                  type="button"
                  className="breadcrumb-link"
                  onClick={() => onSelect(ancestor.id)}
                  title={`Select the ${classLabel(ancestor.className).toLowerCase()} (Esc goes up one level)`}
                >
                  <ClassTile className={ancestor.className} size="sm" />
                  {ancestor.name ?? classLabel(ancestor.className)}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="feature-card-main">
        <ClassTile className={props.className} size="lg" />
        <div className="feature-card-text">
          <h3 className="feature-title">
            {props.title ?? props.name ?? `Unnamed ${face.label.toLowerCase()}`}
          </h3>
          <p className="feature-class">
            <span className="feature-class-label">{face.label}</span>
            <CityGmlName name={props.className} />
            {props.objectid !== undefined && (
              <code className="feature-id" title="Object ID">
                {props.objectid}
              </code>
            )}
          </p>
        </div>
        {props.actions !== undefined && <div className="feature-actions">{props.actions}</div>}
      </div>
      {props.chips}
    </header>
  );
}

/** Findings, what the profile finds missing, and the levels of detail, as chips. */
function StatusChips(props: { readonly detail: FeatureDetail }) {
  const findings = useOpenFindings().get(props.detail.objectid) ?? [];
  const severity = worst(findings);
  const lods = [
    ...new Set(
      props.detail.properties.flatMap((p) =>
        p.reference?.kind === "geometry"
          ? p.qualifiers.filter((q) => q.name === "lod").map((q) => q.value)
          : [],
      ),
    ),
  ].sort();
  if (findings.length === 0 && lods.length === 0) return null;
  return (
    <div className="chips">
      {severity !== undefined && (
        <Chip
          icon={severity === "error" ? "error" : "warning"}
          tone={severity}
          title="Open findings in the change set"
        >
          {findings.length} finding{findings.length === 1 ? "" : "s"}
        </Chip>
      )}
      {lods.map((lod) => (
        <Chip key={lod} icon="shape" title={`Has a geometry in level of detail ${lod}`}>
          LoD {lod}
        </Chip>
      ))}
    </div>
  );
}

/**
 * What the class is, in plain words and in the standard's: its module, what it is a kind of,
 * and links to OGC 20-010. Folded until asked for.
 */
function AboutClass(props: {
  readonly className: string;
  readonly description?: string | undefined;
}) {
  const face = faceOf(props.className);
  const module = moduleFace(props.className);
  const { kinds, ade } = useKinds(props.className);
  return (
    <Section id="about" icon="info" title={`About ${face.label.toLowerCase()}`} open={false}>
      {face.summary !== undefined && <p className="about-summary">{face.summary}</p>}
      {props.description !== undefined && (
        <blockquote className="definition">
          <p>{props.description}</p>
          <footer>
            Definition in {ade ?? "CityGML 3.0"} · <code>{props.className}</code>
          </footer>
        </blockquote>
      )}
      <Sheet>
        {ade !== undefined && (
          <SheetRow
            term="Extension"
            hint="An Application Domain Extension (ADE) registered in this database adds this class to CityGML"
            value={ade}
          />
        )}
        <SheetRow
          term="Module"
          value={
            <span className="class-name">
              <ClassTile className={props.className} size="sm" />
              {face.module}
              {module !== undefined && <span className="muted"> · {module.summary}</span>}
            </span>
          }
        />
        {kinds.length > 0 && (
          <SheetRow
            term="A kind of"
            hint="The more general classes it inherits its properties from"
            value={kinds
              .map((k) =>
                label(k)
                  .replace(/^Abstract /, "")
                  .toLowerCase(),
              )
              .join(" › ")}
          />
        )}
      </Sheet>
      <div className="about-links">
        <StandardLink name={props.className} />
        <StandardLink name={props.className} module>
          The {face.module} module
        </StandardLink>
      </div>
    </Section>
  );
}

interface ClassInfo {
  readonly name: string;
  readonly superclass?: string;
  readonly ade?: string;
}

/** The classes a class inherits from, nearest first, and the ADE defining it, if any. */
function useKinds(className: string): { kinds: readonly string[]; ade?: string | undefined } {
  const classes = useResource<ClassInfo[]>("/registry/classes", "Loading class definitions");
  if (classes?.status !== "ok") return { kinds: [] };
  const byName = new Map(classes.data.map((c) => [c.name, c]));
  const chain: string[] = [];
  for (let c = byName.get(className)?.superclass; c !== undefined; ) {
    chain.push(c);
    c = byName.get(c)?.superclass;
  }
  // The roots every feature shares say nothing about this one.
  return { kinds: chain.slice(0, -3), ade: byName.get(className)?.ade };
}

function CopyButton(props: { readonly text: string; readonly what: string }) {
  return (
    <IconButton
      icon="link"
      label={`Copy ${props.what}`}
      onClick={() => void navigator.clipboard?.writeText(props.text)}
    />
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
          <p className="muted">
            {props.feature.children.length} parts. Continue editing to adjust the last part or draw
            another.
          </p>
        ) : props.contained ? (
          <p className="muted">This part is drawn with its building.</p>
        ) : made === undefined ? (
          <p className="muted">
            Made by {generator?.tool ?? "an import"}, in a shape the editor's tools cannot reopen:
            to change it, remove it and import or draw it again.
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

/**
 * Several features at once (docs/ux/revision-plan.md, R12): what they are, the values the open
 * change set gives all of them, and a property to set on all, as one operation. This is the
 * bulk edit, driven by the selection.
 */
export function ManyInspector(props: {
  readonly members: readonly Member[];
  /** Narrow the selection to some of its members, or to one. */
  readonly onSelect: (members: readonly Member[]) => void;
  readonly onSelectMissing: (members: readonly Member[]) => void;
  readonly onShow: () => void;
  readonly onClear: () => void;
  readonly onNeedChangeSet: (purpose: string, then: () => void) => void;
}) {
  const { members } = props;
  const editing = useEditing();
  const optionLabel = useOptionLabel();
  const [adding, setAdding] = useState<string>();
  const byClass = Map.groupBy(members, (m) => m.className);
  const read = useClassViews([...byClass.keys()]);
  const views = read?.status === "ok" ? read.data : undefined;
  const objectids = members.map((m) => m.objectid);
  const tooMany = members.length > MAX_OBJECTIDS;
  // Properties every selected class has and that can be edited, required ones first.
  const first = views === undefined ? [] : ([...views.values()][0] ?? []);
  const common = first
    .filter(
      (v) =>
        v.editable !== undefined &&
        [...(views?.values() ?? [])].every((list) => list.some((w) => w.name === v.name)),
    )
    .sort((a, b) => Number(b.required === true) - Number(a.required === true));
  // Values the change set gives every selected feature alike.
  const edits =
    editing.open === undefined || !editing.canEdit
      ? new Map<string, Map<string, readonly PropertyInput[]>>()
      : collectEdits(editing.open.changeSet.operations);
  const shared = common.flatMap((view) => {
    const values = objectids.map((id) => edits.get(id)?.get(view.name));
    const firstValue = values[0];
    const same =
      firstValue !== undefined &&
      values.every((v) => v !== undefined && JSON.stringify(v) === JSON.stringify(firstValue));
    return same ? [{ view, values: firstValue }] : [];
  });
  const editable = editing.canEdit && editing.registry !== undefined && !tooMany;
  const addingView = common.find((v) => v.name === adding);
  const [only] = byClass.keys();

  return (
    <div className="inspector-body">
      <FeatureHeader
        className={byClass.size === 1 && only !== undefined ? only : "core:AbstractCityObject"}
        name={undefined}
        title={`${members.length.toLocaleString()} features selected`}
        actions={
          <>
            <IconButton icon="frame" label="Frame them in the 3D view" onClick={props.onShow} />
            <IconButton icon="close" label="Clear the selection (Esc)" onClick={props.onClear} />
          </>
        }
        chips={
          <div className="chips">
            {[...byClass].map(([className, list]) => (
              <Chip key={className}>
                <ClassTile className={className} size="sm" />
                {classLabel(className)} {list.length.toLocaleString()}
              </Chip>
            ))}
          </div>
        }
      />

      <SelectionCompleteness members={members} onSelect={props.onSelectMissing} />

      <Section
        id="many-attributes"
        icon="attributes"
        title="Set on all of them"
        explain="A value set here is set on every selected feature, as one change."
        aside={
          editing.readOnly === undefined && editing.open === undefined ? (
            <button
              type="button"
              className="button small"
              onClick={() => props.onNeedChangeSet("Editing values", () => undefined)}
            >
              Start editing
            </button>
          ) : undefined
        }
      >
        {editing.readOnly !== undefined && shared.length === 0 && (
          <p className="muted">Read-only: {editing.readOnly}.</p>
        )}
        {tooMany && (
          <p className="notice" role="note">
            One edit takes at most {MAX_OBJECTIDS.toLocaleString()} features: select fewer.
          </p>
        )}
        {shared.length > 0 && (
          <Sheet>
            {shared.map(({ view, values }) => (
              <SheetRow
                key={view.name}
                tone="draft"
                name={label(view.name)}
                term={<PropertyTerm name={view.name} />}
                value={
                  <span className="values">
                    <Chip tone="draft">draft</Chip>
                    {values.map((value) => (
                      <InputValue
                        key={JSON.stringify(value)}
                        value={value}
                        registry={editing.registry}
                        top={view.name}
                      />
                    ))}
                  </span>
                }
                actions={
                  editing.canEdit ? (
                    <IconButton
                      icon="undo"
                      label={`Drop the edit of ${label(view.name)} from all of them`}
                      onClick={() => void editing.revertProperty(objectids, view.name)}
                    />
                  ) : undefined
                }
              />
            ))}
          </Sheet>
        )}
        {addingView !== undefined && editing.registry !== undefined ? (
          <div className="sheet-editor">
            <PropertyEditor
              property={addingView}
              registry={editing.registry}
              initial={[]}
              busy={editing.busy}
              onSave={async (values) => {
                if (await editing.setProperty(objectids, addingView.name, values)) {
                  setAdding(undefined);
                }
              }}
              onCancel={() => setAdding(undefined)}
            />
          </div>
        ) : (
          editable &&
          common.length > 0 && (
            <AddProperty
              label="Set a property on all…"
              names={common}
              optionLabel={optionLabel}
              onPick={setAdding}
            />
          )
        )}
        {read?.status === "error" ? (
          <ErrorState what="their attributes" message={read.message} retry={read.retry} />
        ) : (
          views === undefined && <Skeleton lines={2} />
        )}
      </Section>

      <Section id="many-members" icon="group" title="Selected" count={members.length}>
        <ul className="member-list">
          {members.slice(0, MEMBERS_LISTED).map((m) => (
            <li key={m.objectid}>
              <button
                type="button"
                className="feature-link member-link"
                title={`Select only ${m.objectid}`}
                onClick={() => props.onSelect([m])}
              >
                <ClassTile className={m.className} size="sm" />
                <span className="feature-link-name">{classLabel(m.className)}</span>
                <span className="muted">{m.objectid}</span>
              </button>
            </li>
          ))}
        </ul>
        {members.length > MEMBERS_LISTED && (
          <p className="muted">
            and {(members.length - MEMBERS_LISTED).toLocaleString()} more; narrow the selection to
            see them.
          </p>
        )}
      </Section>
    </div>
  );
}

/** How many selected features the inspector lists by name; beyond, a count. */
const MEMBERS_LISTED = 30;

/**
 * What the profile finds missing in the selection (ADR-0013): per class and required property,
 * how many lack it; each count narrows the selection to them, to fill it in.
 */
function SelectionCompleteness(props: {
  readonly members: readonly Member[];
  readonly onSelect: (members: readonly Member[]) => void;
}) {
  const begin = useBeginActivity();
  const track = useTrackActivity();
  const { profile, dataVersion } = useEditing();
  const [counts, setCounts] = useState<Sent<RequirementCount[]>>();
  const [problem, setProblem] = useState<string>();
  const key = props.members.map((m) => m.objectid).join(" ");
  const required = profile !== undefined && profile.required.length > 0;
  const tooMany = props.members.length > MAX_OBJECTIDS;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the members; data changes reload.
  useEffect(() => {
    if (!required || tooMany) return;
    let current = true;
    const end = begin("Checking selection completeness");
    setCounts(undefined);
    void send<RequirementCount[]>("POST", "/completeness", { objectids: key.split(" ") })
      .then((sent) => {
        if (current) setCounts(sent);
      })
      .finally(end);
    return () => {
      current = false;
      end();
    };
  }, [begin, key, required, tooMany, dataVersion]);
  if (!required || tooMany) return null;

  const lacking = counts?.ok === true ? counts.data.filter((c) => c.missing > 0) : [];
  const narrow = (c: RequirementCount) =>
    track("Finding features with missing values", async () => {
      setProblem(undefined);
      const query = new URLSearchParams({ class: c.className, property: c.property });
      const answer = await get<{ objectids: string[] }>(`/features/select?${query}`);
      if (!answer.ok) {
        setProblem(`Could not find those features: ${answer.message}`);
        return;
      }
      const found = new Set(answer.data.objectids);
      props.onSelect(props.members.filter((m) => found.has(m.objectid)));
    });
  return (
    <Section
      id="many-completeness"
      icon="missing"
      title="Completeness"
      count={counts?.ok === true ? lacking.length || undefined : undefined}
      tone={lacking.length > 0 ? "warning" : undefined}
      explain={`What the profile “${profile.title}” requires and these features lack.`}
    >
      {counts === undefined && <Skeleton lines={2} />}
      {counts?.ok === false && (
        <p className="bar-problem" role="alert">
          Could not count what is missing: {counts.message}
        </p>
      )}
      {counts?.ok === true && lacking.length === 0 && (
        <p className="muted">
          {counts.data.length === 0
            ? "The profile requires nothing of these."
            : "Every one has what the profile requires."}
        </p>
      )}
      {lacking.length > 0 && (
        <ul className="missing-list" aria-label="Missing in the selection">
          {lacking.map((c) => (
            <li key={`${c.className} ${c.property}`}>
              <span title={`${c.className} · ${c.property}`}>
                {classLabel(c.className)} · {label(c.property)}
              </span>
              <button
                type="button"
                className="link-button"
                title="Select and frame these features"
                onClick={() => void narrow(c)}
              >
                {c.missing.toLocaleString()} of {c.features.toLocaleString()} missing
              </button>
            </li>
          ))}
        </ul>
      )}
      {problem !== undefined && (
        <p className="bar-problem" role="alert">
          {problem}
        </p>
      )}
    </Section>
  );
}

/** The property views of some classes, by class, once all are loaded, or why they are not. */
function useClassViews(
  classNames: readonly string[],
): Resource<ReadonlyMap<string, readonly ClassPropertyView[]>> | undefined {
  const begin = useBeginActivity();
  const key = classNames.join(" ");
  const [views, setViews] = useState<Resource<ReadonlyMap<string, readonly ClassPropertyView[]>>>();
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` runs the reads again.
  useEffect(() => {
    let current = true;
    setViews({ status: "loading" });
    const names = key.split(" ").filter((n) => n !== "");
    const end = begin("Loading property definitions");
    void Promise.all(
      names.map(async (name) => {
        const path = `/registry/classes/${encodeURIComponent(name)}/properties`;
        return [name, await get<ClassPropertyView[]>(path)] as const;
      }),
    )
      .then((loaded) => {
        if (!current) return;
        const failed = loaded.find(([, read]) => !read.ok)?.[1];
        setViews(
          failed !== undefined && !failed.ok
            ? { status: "error", message: failed.message, retry }
            : {
                status: "ok",
                data: new Map(
                  loaded.flatMap(([name, read]) => (read.ok ? [[name, read.data]] : [])),
                ),
              },
        );
      })
      .finally(end);
    return () => {
      current = false;
      end();
    };
  }, [begin, key, attempt, retry]);
  return views;
}

/** "Add a property…": a choice of properties, required ones marked. */
function AddProperty(props: {
  readonly label: string;
  readonly names: readonly ClassPropertyView[];
  readonly optionLabel: (name: string) => string;
  readonly onPick: (name: string) => void;
}) {
  return (
    <select
      className="input add-property"
      aria-label={props.label}
      value=""
      onChange={(e) => props.onPick(e.target.value)}
    >
      <option value="" disabled>
        {props.label}
      </option>
      {props.names.map((v) => (
        <option key={v.name} value={v.name}>
          {props.optionLabel(v.name)}
          {v.required === true ? " (required)" : ""}
        </option>
      ))}
    </select>
  );
}

/**
 * The properties of a feature, in three sections: its attributes (declared by its class in the
 * registry), the data provider's attributes (stored but not declared: CityGML Generics), and its
 * structure and shape (contained features and geometries, as the stored data says). With a
 * change set open, editable ones change in place; pending values show as drafts until commit.
 */
function Properties(props: {
  readonly detail: FeatureDetail;
  readonly onSelect: (id: number) => void;
  readonly onSelectMany?: (members: readonly Member[]) => void;
  readonly onNeedChangeSet: (purpose: string, then: () => void) => void;
  /** Select a current feature by objectid; given with `onShowDefect`, a stored shape can be checked. */
  readonly onLocate?: (objectid: string) => void;
  readonly onShowDefect?: (at: DefectLines) => void;
}) {
  const { detail } = props;
  const editing = useEditing();
  const optionLabel = useOptionLabel();
  const views = useResource<ClassPropertyView[]>(
    `/registry/classes/${encodeURIComponent(detail.className)}/properties`,
    "Loading property definitions",
  );
  const [editingName, setEditingName] = useState<string>();
  const [adding, setAdding] = useState<string>();
  const findings = useOpenFindings().get(detail.objectid) ?? [];
  const history = useResource<FeatureVersionRecord[]>(
    detail.id === 0 ? null : `/history?objectid=${encodeURIComponent(detail.objectid)}`,
    "Loading feature history",
    editing.dataVersion,
  );
  const originOf = (name: string): Origin =>
    history?.status === "ok"
      ? { status: "ok", version: valueOrigin(history.data, detail.id, name) }
      : { status: history?.status === "error" ? "error" : "loading" };

  const current = detail.provenance.terminationDate === undefined;
  const editable = current && editing.canEdit && editing.registry !== undefined;
  // A committed change set's edits are the current values now, not drafts.
  const pending =
    editing.open === undefined || !editing.canEdit
      ? new Map<string, readonly PropertyInput[]>()
      : (collectEdits(editing.open.changeSet.operations).get(detail.objectid) ?? new Map());
  const byName = Map.groupBy(detail.properties, (p) => p.name);
  const loaded = views?.status === "ok";
  const viewOf = (name: string) => (loaded ? views.data.find((v) => v.name === name) : undefined);
  // Schema order, not row order: a commit copies rows, so their ids say nothing.
  const order = (name: string) => {
    const index = loaded ? views.data.findIndex((v) => v.name === name) : -1;
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  const names = [
    ...new Set([...byName.keys(), ...pending.keys(), ...(adding ? [adding] : [])]),
  ].sort((a, b) => order(a) - order(b));
  // What the profile still asks of it, as validation judges it: on itself, or on its parts.
  const asked = new Map((detail.missing ?? []).map((m) => [m.property, m]));
  const askedHere = (name: string) => asked.has(name) && asked.get(name)?.parts === undefined;
  const missing =
    current && loaded
      ? views.data.filter(
          (v) =>
            askedHere(v.name) &&
            (byName.get(v.name) ?? []).length === 0 &&
            (pending.get(v.name)?.length ?? 0) === 0 &&
            v.name !== adding,
        )
      : [];
  const onParts = current
    ? [...asked.values()].flatMap((m) => (m.parts === undefined ? [] : [{ ...m, parts: m.parts }]))
    : [];
  // Asked-for ones first, so the profile's asks are at hand.
  const addable = loaded
    ? views.data
        .filter((v) => v.editable !== undefined && !names.includes(v.name))
        .sort((a, b) => Number(askedHere(b.name)) - Number(askedHere(a.name)))
    : [];

  const save = async (name: string, values: readonly PropertyInput[]) => {
    if (await editing.setProperty([detail.objectid], name, values)) {
      setEditingName(undefined);
      setAdding(undefined);
    }
  };

  const kindOf = (name: string): "geometry" | "part" | "attribute" => {
    const values = byName.get(name) ?? [];
    if (values.length > 0 && values.every((v) => v.reference?.kind === "geometry")) {
      return "geometry";
    }
    return values.some(
      (v) => v.reference?.kind === "feature" && v.reference.relation === "contains",
    )
      ? "part"
      : "attribute";
  };
  const attributes = names.filter((n) => kindOf(n) === "attribute");
  // Stored but not declared by the class: the data provider's own (CityGML Generics).
  const declared = attributes.filter((n) => !loaded || viewOf(n) !== undefined);
  const generic = attributes.filter((n) => loaded && viewOf(n) === undefined);
  const parts = names.filter((n) => kindOf(n) === "part");
  const geometries = names.filter((n) => kindOf(n) === "geometry");

  const row = (name: string) => {
    const values = byName.get(name) ?? [];
    const draft = pending.get(name);
    const view = viewOf(name);
    const canChange = editable && view?.editable !== undefined;
    if ((editingName === name || adding === name) && view && editing.registry) {
      return (
        <div key={name} className="sheet-editor">
          <PropertyEditor
            property={view}
            registry={editing.registry}
            initial={draft ?? values.map((v) => toInput(v, editing.registry))}
            busy={editing.busy}
            onSave={(next) => void save(name, next)}
            onCancel={() => {
              setEditingName(undefined);
              setAdding(undefined);
            }}
          />
        </div>
      );
    }
    return (
      <PropertyRow
        key={name}
        name={name}
        view={view}
        generic={loaded && view === undefined}
        values={values}
        draft={draft}
        findings={findings.filter((f) => propertyOf(f) === name)}
        origin={originOf(name)}
        editing={editing}
        onSelect={props.onSelect}
        {...(props.onSelectMany === undefined ? {} : { onSelectMany: props.onSelectMany })}
        {...(canChange ? { onEdit: () => setEditingName(name) } : {})}
        {...(draft !== undefined && editing.canEdit
          ? { onUndo: () => void editing.revertProperty([detail.objectid], name) }
          : {})}
      />
    );
  };

  return (
    <>
      <Section
        id="attributes"
        icon="attributes"
        title="Attributes"
        count={declared.length || undefined}
        tone={missing.length > 0 ? "warning" : undefined}
        explain={
          <>
            What the CityGML schema says this kind of feature can have. Press{" "}
            <Icon name="info" size={14} /> on a row for its definition and where its value comes
            from.
          </>
        }
        aside={
          current && editing.readOnly === undefined && editing.open === undefined ? (
            <button
              type="button"
              className="button small"
              title="Edits go into a change set: say what they are for first"
              onClick={() => props.onNeedChangeSet("Editing values", () => undefined)}
            >
              Start editing
            </button>
          ) : undefined
        }
      >
        {declared.length === 0 && missing.length === 0 && onParts.length === 0 && loaded && (
          <p className="empty">No attributes are set.</p>
        )}
        {!loaded && views?.status !== "error" && <Skeleton lines={3} />}
        <Sheet>
          {declared.map(row)}
          {missing.map((v) => (
            <SheetRow
              key={v.name}
              tone="missing"
              name={label(v.name)}
              term={<PropertyTerm name={v.name} />}
              value={
                <Chip
                  icon="missing"
                  tone="warning"
                  title={`Required by “${editing.profile?.title}”`}
                >
                  Missing · required
                </Chip>
              }
              actions={
                editable && v.editable !== undefined && adding === undefined ? (
                  <IconButton
                    icon="edit"
                    label={`Fill in ${label(v.name)}`}
                    onClick={() => setAdding(v.name)}
                  />
                ) : undefined
              }
            />
          ))}
          {onParts.map(({ property, parts }) => {
            const text = `Missing on ${parts.lacking.length} of ${plural(parts.of, "part")}`;
            const { onSelectMany } = props;
            return (
              <SheetRow
                key={property}
                tone="missing"
                name={label(property)}
                term={<PropertyTerm name={property} />}
                value={
                  onSelectMany === undefined ? (
                    <Chip icon="missing" tone="warning">
                      {text}
                    </Chip>
                  ) : (
                    <button
                      type="button"
                      className="chip chip-warning chip-button"
                      title={`Required by “${editing.profile?.title}” on the building or each of its parts. Select ${parts.lacking.length === 1 ? "it" : "them"}, to fill it in`}
                      onClick={() => onSelectMany(parts.lacking)}
                    >
                      <Icon name="missing" size={14} />
                      {text}
                    </button>
                  )
                }
              />
            );
          })}
        </Sheet>
        {editable && addable.length > 0 && adding === undefined && (
          <AddProperty
            label="Add an attribute…"
            names={addable}
            optionLabel={optionLabel}
            onPick={setAdding}
          />
        )}
      </Section>

      {generic.length > 0 && (
        <Section
          id="generic"
          icon="generic"
          title="Data provider's attributes"
          count={generic.length}
          open={false}
          explain={
            <>
              Name–value pairs added by whoever made the data, outside the class's schema (CityGML
              Generics). EPSq shows them as they are.
            </>
          }
        >
          <Sheet>{generic.map(row)}</Sheet>
        </Section>
      )}

      {(parts.length > 0 || geometries.length > 0 || detail.envelope !== undefined) && (
        <Section
          id="structure"
          icon="structure"
          title="Structure and shape"
          explain="The features it contains, and the geometries that give it a shape in each level of detail."
        >
          {parts.length > 0 && <Sheet>{parts.map(row)}</Sheet>}
          {geometries.length > 0 && (
            <div className="shape-list">
              {geometries.map((name) => (
                <Chip key={name} icon="shape" title={name}>
                  {label(name)}
                </Chip>
              ))}
            </div>
          )}
          {detail.envelope !== undefined && (
            <Sheet>
              <SheetRow
                term="Size"
                hint="Width × depth × height of the box around it, in the database CRS units"
                value={extent(detail.envelope)}
              />
            </Sheet>
          )}
          {props.onLocate !== undefined &&
            props.onShowDefect !== undefined &&
            detail.provenance.terminationDate === undefined && (
              <ShapeCheck
                key={detail.objectid}
                objectid={detail.objectid}
                onLocate={props.onLocate}
                onShowDefect={props.onShowDefect}
              />
            )}
        </Section>
      )}

      {detail.id !== 0 && detail.provenance.terminationDate === undefined && (
        <FacadeImages key={detail.objectid} objectid={detail.objectid} />
      )}
    </>
  );
}

/** A property's plain label, with its CityGML name when the person asked for names. */
function PropertyTerm(props: { readonly name: string }) {
  return (
    <span className="property-term">
      {label(props.name)}
      <CityGmlName name={props.name} />
    </span>
  );
}

function PropertyRow(props: {
  readonly name: string;
  readonly view: ClassPropertyView | undefined;
  /** Not declared by the class: a data provider's attribute. */
  readonly generic: boolean;
  readonly values: readonly PropertyValue[];
  readonly draft: readonly PropertyInput[] | undefined;
  readonly findings: readonly StoredFinding[];
  readonly origin: Origin;
  readonly editing: Editing;
  readonly onSelect: (id: number) => void;
  readonly onSelectMany?: (members: readonly Member[]) => void;
  readonly onEdit?: () => void;
  readonly onUndo?: () => void;
}) {
  const { registry } = props.editing;
  const { draft, name } = props;
  const plain = label(name);
  const long = props.values.some((v) => v.children.length > 0 || String(v.value ?? "").length > 28);
  return (
    <SheetRow
      name={plain}
      tone={draft === undefined ? undefined : "draft"}
      wide={long || props.findings.length > 0 || props.values.length > 1 || isRelated(props)}
      term={<PropertyTerm name={name} />}
      value={
        <>
          {props.findings.map((f) => (
            <span key={f.id} className={`property-finding severity-${f.severity}`}>
              <span className="finding-severity">{findingLabel(f)}</span> {f.message}
            </span>
          ))}
          {draft === undefined ? (
            <Values
              values={props.values}
              onSelect={props.onSelect}
              {...(props.onSelectMany === undefined ? {} : { onSelectMany: props.onSelectMany })}
            />
          ) : (
            <span className="values">
              <Chip tone="draft" title="Set in the open change set, not committed yet">
                draft
              </Chip>
              {draft.length === 0 ? (
                <span className="muted">removed</span>
              ) : (
                draft.map((value, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: draft values have no identity.
                  <InputValue key={i} value={value} registry={registry} top={name} />
                ))
              )}
              {props.values.length > 0 && (
                <span className="was">
                  was{" "}
                  {props.values.map((p) => (
                    <PropertyContent key={p.id} property={p} onSelect={props.onSelect} />
                  ))}
                </span>
              )}
            </span>
          )}
        </>
      }
      details={
        <PropertyDetails
          name={name}
          view={props.view}
          generic={props.generic}
          description={props.view?.description}
          origin={props.origin}
          draftIn={draft === undefined ? undefined : props.editing.open?.changeSet.intent}
        />
      }
      actions={
        <>
          {props.onUndo !== undefined && (
            <IconButton
              icon="undo"
              label={`Drop the edit of ${plain} from the change set`}
              onClick={props.onUndo}
            />
          )}
          {props.onEdit !== undefined && (
            <IconButton icon="edit" label={`Edit ${plain}`} onClick={props.onEdit} />
          )}
        </>
      }
    />
  );
}

const isRelated = (props: { readonly values: readonly PropertyValue[] }) =>
  props.values.length > 0 && props.values.every((v) => relatedFeature(v) !== undefined);

/**
 * The feature a value points at: the value itself, or its one part that is a reference with
 * qualifiers beside it (a group member and its role, ADR-0019).
 */
function relatedFeature(value: PropertyValue): FeatureSummary | undefined {
  if (value.reference?.kind === "feature") {
    return value.children.length === 0 ? value.reference.feature : undefined;
  }
  const [only, ...more] = value.children.filter((c) => c.reference?.kind === "feature");
  return only?.reference?.kind === "feature" && more.length === 0
    ? only.reference.feature
    : undefined;
}

/** What a property means and where its value comes from, under its row. */
function PropertyDetails(props: {
  readonly name: string;
  readonly view: ClassPropertyView | undefined;
  readonly generic: boolean;
  readonly description: string | undefined;
  readonly origin: Origin;
  readonly draftIn: string | undefined;
}) {
  const { view } = props;
  const help = useHelp();
  return (
    <div className="property-details">
      {props.generic ? (
        <p>
          An attribute the data provider added; the CityGML schema of this class does not define it,
          so EPSq cannot say more about what it means.
        </p>
      ) : (
        props.description !== undefined && <p className="definition-text">{props.description}</p>
      )}
      <p className="muted">
        <OriginNote origin={props.origin} draftIn={props.draftIn} />
      </p>
      <p className="property-details-names">
        <code className="citygml-name" data-module={faceOf(props.name).colour}>
          {props.name}
        </code>
        {view?.declaredBy !== undefined && (
          <span className="muted"> declared by {label(view.declaredBy).toLowerCase()}</span>
        )}
        {view?.required === true && <Chip tone="warning">required by the profile</Chip>}
      </p>
      <div className="about-links">
        {view?.declaredBy !== undefined && (
          <StandardLink name={view.declaredBy}>Read in the standard</StandardLink>
        )}
        {!help.showNames && (
          <button type="button" className="link-button" onClick={() => help.setShowNames(true)}>
            Show CityGML names everywhere
          </button>
        )}
      </div>
    </div>
  );
}

/** A pending value, as compactly as the current ones are shown. */
export function InputValue(props: {
  readonly value: PropertyInput;
  readonly registry: FormRegistry | undefined;
  /** The property, for a top-level value: its codes without a code space use the profile's list. */
  readonly top?: string;
}) {
  const { value, registry } = props;
  const codeSpace = registry?.types
    .get(value.type)
    ?.qualifiers.find((q) => q.namesCodelist === true);
  const list =
    codeSpace &&
    registry?.codelists.get(
      value.qualifiers?.[codeSpace.name] ??
        (props.top === undefined ? "" : (registry.defaultCodeLists[props.top] ?? "")),
    );
  const definition = list?.entries.find((e) => e.code === String(value.value))?.definition;
  const unit = value.qualifiers?.uom;
  return (
    <span className="value">
      {definition !== undefined ? (
        <>
          {definition} <code className="muted">{String(value.value)}</code>
        </>
      ) : (
        value.value !== undefined && String(value.value)
      )}
      {unit !== undefined && ` ${unitSymbol(unit)}`}
      {(value.children ?? []).map((child) => (
        <span key={child.name} className="qualifier">
          {" "}
          {label(child.name)}: <InputValue value={child} registry={registry} />
        </span>
      ))}
    </span>
  );
}

/** A stored value as a form's starting point. */
function toInput(value: PropertyValue, registry: FormRegistry | undefined): PropertyInput {
  const type = value.type ?? "";
  const valueType = registry?.types.get(type)?.valueType;
  const raw = value.value;
  const typed =
    raw === undefined
      ? undefined
      : valueType === "boolean"
        ? Number(raw) === 1
        : valueType === "integer" || valueType === "double"
          ? Number(raw)
          : String(raw);
  const qualifiers = Object.fromEntries(value.qualifiers.map((q) => [q.name, q.value]));
  return {
    type,
    ...(typed === undefined ? {} : { value: typed }),
    ...(value.qualifiers.length === 0 ? {} : { qualifiers }),
    ...(value.children.length === 0
      ? {}
      : { children: value.children.map((c) => ({ ...toInput(c, registry), name: c.name })) }),
  };
}

/** Many related features read as a summary by class first; the full list is one click away. */
const SUMMARY_FROM = 4;

function Values(props: {
  readonly values: readonly PropertyValue[];
  readonly onSelect: (id: number) => void;
  /** Given, each class in the summary selects its features (a part's roofs, its walls). */
  readonly onSelectMany?: (members: readonly Member[]) => void;
}) {
  const [all, setAll] = useState(false);
  const { values } = props;
  const features = values.flatMap((v) => relatedFeature(v) ?? []);
  const related = features.length === values.length;
  if (related && values.length >= SUMMARY_FROM && !all) {
    const { onSelectMany } = props;
    const byClass = Map.groupBy(features, (f) => f.className);
    return (
      <span className="values">
        {[...byClass].map(([className, list]) => {
          const content = (
            <>
              <ClassTile className={className} size="sm" />
              {plural(list.length, classLabel(className).toLowerCase())}
            </>
          );
          return onSelectMany === undefined ? (
            <Chip key={className}>{content}</Chip>
          ) : (
            <button
              key={className}
              type="button"
              className="chip chip-button"
              title={list.length === 1 ? "Select it" : `Select these ${list.length}`}
              onClick={() => onSelectMany(list)}
            >
              {content}
            </button>
          );
        })}
        {onSelectMany !== undefined && byClass.size > 1 && (
          <button type="button" className="link-button" onClick={() => onSelectMany(features)}>
            Select all {values.length}
          </button>
        )}
        <button type="button" className="link-button" onClick={() => setAll(true)}>
          List all {values.length}
        </button>
      </span>
    );
  }
  return (
    <span className={related ? "values stacked" : "values"}>
      {values.map((p) =>
        p.children.length > 0 ? (
          <Nested key={p.id} property={p} onSelect={props.onSelect} />
        ) : (
          <PropertyContent key={p.id} property={p} onSelect={props.onSelect} />
        ),
      )}
    </span>
  );
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/**
 * A value made of parts (a height: value, status, references) on one line, its parts one
 * click away.
 */
function Nested(props: {
  readonly property: PropertyValue;
  readonly onSelect: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const { property } = props;
  const summary = property.children
    .filter((c) => c.value !== undefined)
    .slice(0, 2)
    .map((c) => {
      const unit = c.qualifiers.find((q) => q.name === "uom");
      return `${c.definition ?? c.value}${unit === undefined ? "" : ` ${unitSymbol(unit.value)}`}`;
    });
  return (
    <span className="nested-value">
      <button
        type="button"
        className="nested-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <PropertyContent property={property} onSelect={props.onSelect} />
        {summary.join(" · ")}
        {property.children.length > summary.length && <span className="muted"> · …</span>}
      </button>
      {open && (
        <Sheet nested>
          {property.children.map((child) => (
            <SheetRow
              key={child.id}
              term={<PropertyTerm name={child.name} />}
              hint={child.description}
              value={
                child.children.length > 0 ? (
                  <Nested property={child} onSelect={props.onSelect} />
                ) : (
                  <PropertyContent property={child} onSelect={props.onSelect} />
                )
              }
            />
          ))}
        </Sheet>
      )}
    </span>
  );
}

function PropertyContent(props: {
  readonly property: PropertyValue;
  readonly onSelect: (id: number) => void;
}) {
  const { value, definition, qualifiers, reference } = props.property;
  const { registry } = useEditing();
  const unit = qualifiers.find((q) => q.name === "uom");
  // A resolved code shows its definition; the code space is then implied by the codelist.
  const others = qualifiers.filter(
    (q) => q !== unit && !(definition !== undefined && q.name === "codeSpace"),
  );
  return (
    <>
      {value !== undefined && definition !== undefined && (
        <span className="value">
          {definition} <code className="muted">{value}</code>
        </span>
      )}
      {value !== undefined && definition === undefined && (
        <span className="value">
          {value}
          {unit !== undefined && <span title={unit.value}> {unitSymbol(unit.value)}</span>}
          {codeStatus(props.property, registry) === "unknown" && (
            <span
              className="muted"
              title="Its meaning is unknown: the data names no code list for it, and the project's profile names none for this property"
            >
              {" "}
              · <Term topic="codelist">code list</Term> unknown
            </span>
          )}
          {codeStatus(props.property, registry) === "outside" && (
            <span
              className="code-outside"
              title="The code list it is checked against, its own or the one the profile binds to this property, has no such code: pick one from the list"
            >
              {" "}
              · not in its <Term topic="codelist">code list</Term>
            </span>
          )}
        </span>
      )}
      {reference?.kind === "feature" && (
        <button
          type="button"
          className="feature-link"
          onClick={() => props.onSelect(reference.feature.id)}
          title={`${reference.relation === "contains" ? "Contained" : "Related"} feature ${reference.feature.objectid}`}
        >
          <ClassTile className={reference.feature.className} size="sm" />
          <span className="feature-link-name">
            {reference.feature.name ?? classLabel(reference.feature.className)}
          </span>
          <span className="muted">{reference.feature.objectid}</span>
        </button>
      )}
      {reference !== undefined && reference.kind !== "feature" && (
        <span className="muted">
          {reference.kind === "other" ? reference.table : label(reference.kind)} #{reference.id}
        </span>
      )}
      {others.map((q) => (
        <span key={q.name} className="qualifier">
          {label(q.name)} {q.value}
        </span>
      ))}
    </>
  );
}

/**
 * A value of a code type (one whose qualifiers name a code list), by the registry. A name
 * without a code space is a plain name.
 */
function isCode(property: PropertyValue, registry: FormRegistry | undefined): boolean {
  if (property.name === NAME_PROPERTY && !property.qualifiers.some((q) => q.name === "codeSpace")) {
    return false;
  }
  const type = property.type === undefined ? undefined : registry?.types.get(property.type);
  return type?.qualifiers.some((q) => q.namesCodelist === true) ?? false;
}

/**
 * A code without a meaning: no list to read it from (unknown), or not in the list it is
 * checked against (outside), as validation's `semantic.codelist-value` judges it (R5).
 */
function codeStatus(
  property: PropertyValue,
  registry: FormRegistry | undefined,
): "unknown" | "outside" | undefined {
  if (!isCode(property, registry)) return undefined;
  const url =
    property.qualifiers.find((q) => q.name === "codeSpace")?.value ??
    registry?.defaultCodeLists[property.name];
  const list = url === undefined ? undefined : registry?.codelists.get(url);
  if (list === undefined) return "unknown";
  return list.entries.some((e) => e.code === property.value) ? undefined : "outside";
}

type Origin =
  | { readonly status: "loading" | "error" }
  | { readonly status: "ok"; readonly version: FeatureVersionRecord | undefined };

/** Where a value comes from (guidelines, interaction rule 3): change set, author, sources. */
function OriginNote(props: { readonly origin: Origin; readonly draftIn: string | undefined }) {
  const { origin } = props;
  if (props.draftIn !== undefined) {
    return <>Edited in the open change set “{props.draftIn}”; not committed yet.</>;
  }
  if (origin.status !== "ok") {
    return origin.status === "loading" ? (
      <>Looking up where this value comes from…</>
    ) : (
      <>Where this value comes from could not be looked up; see History.</>
    );
  }
  if (origin.version === undefined) {
    return <>Where this value comes from could not be looked up; see History.</>;
  }
  const { changeSet, creationDate, reasonForUpdate } = origin.version;
  if (changeSet === undefined) {
    return (
      <>
        From the data EPSq started with
        {creationDate === undefined ? "" : `, in the model since ${formatDate(creationDate)}`}
        {reasonForUpdate === undefined ? "." : `. Recorded reason: “${reasonForUpdate}”.`}
      </>
    );
  }
  return (
    <>
      Set by {changeSet.committedBy} on {formatDate(changeSet.committedAt)} in “{changeSet.intent}”.{" "}
      {changeSet.sources.length > 0 &&
        `Source${changeSet.sources.length === 1 ? "" : "s"}: ${changeSet.sources.map((s) => s.title).join(", ")}.`}
    </>
  );
}

/** Open findings of this feature in the open change set, above its properties. */
function FeatureFindings(props: { readonly objectid: string }) {
  const findings = useOpenFindings().get(props.objectid) ?? [];
  const severity = worst(findings);
  if (findings.length === 0) return null;
  return (
    <Section
      id="findings"
      icon={severity === "error" ? "error" : "warning"}
      title="Findings"
      count={findings.length}
      tone={severity === "error" ? "error" : "warning"}
      explain={
        <>
          What the checks noticed in this change set. <Term topic="finding">Findings</Term> that
          block must be fixed before commit.
        </>
      }
    >
      <ul className="finding-list">
        {findings.map((f) => (
          <li key={f.id} className={`finding severity-${f.severity}`}>
            <span className="finding-severity">{findingLabel(f)}</span>
            <span className="finding-message">{f.message}</span>
            {propertyOf(f) !== undefined && (
              <span className="muted">{label(propertyOf(f) ?? "")}</span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/**
 * The geometry checks a change set gets, run on request on the shape as stored (roadmap R5),
 * the terrain under it included (R6): defects already in the data, each one outlined in the
 * 3D view and its surface selectable.
 */
function ShapeCheck(props: {
  readonly objectid: string;
  readonly onLocate: (objectid: string) => void;
  readonly onShowDefect: (at: DefectLines) => void;
}) {
  const { onShowDefect } = props;
  const [asked, setAsked] = useState(0);
  const [shown, setShown] = useState<number>();
  const checked = useResource<GeometryCheck>(
    asked === 0 ? null : `/geometry-check?objectid=${encodeURIComponent(props.objectid)}`,
    "Checking the geometry",
    asked,
  );
  // The outline belongs to this check: it goes with it, and with each new run.
  useEffect(() => () => onShowDefect([]), [onShowDefect]);
  const again = () => {
    setAsked((n) => n + 1);
    setShown(undefined);
    onShowDefect([]);
  };
  if (checked === undefined || checked.status === "loading") {
    return (
      <div className="shape-check">
        <button
          type="button"
          className="link-button"
          disabled={checked !== undefined}
          onClick={again}
        >
          {checked === undefined ? "Check the geometry" : "Checking the geometry…"}
        </button>
        <p className="muted">
          The checks a change set's shapes get, on the shape as it is stored: what is wrong with it
          already, and whether it stands on the terrain where a terrain layer lies under it.
        </p>
      </div>
    );
  }
  if (checked.status === "error") {
    return <ErrorState what="the geometry check" message={checked.message} retry={checked.retry} />;
  }
  const { polygons, findings } = checked.data;
  const count = `${polygons} polygon${polygons === 1 ? "" : "s"}`;
  const show = (index: number, at: DefectLines) => {
    const hide = shown === index;
    setShown(hide ? undefined : index);
    onShowDefect(hide ? [] : at);
  };
  return (
    <div className="shape-check" role="status">
      <p>
        {findings.length === 0
          ? `No defects in its ${count}.`
          : `${findings.length} defect${findings.length === 1 ? "" : "s"} already in the data, in its ${count}:`}{" "}
        <button type="button" className="link-button" onClick={again}>
          Check again
        </button>
      </p>
      {findings.length > 0 && (
        <ul className="finding-list">
          {findings.map((f, index) => (
            <li
              key={JSON.stringify([f.objectid, f.details])}
              className={`finding severity-${f.severity}`}
            >
              <span className="finding-severity">In the data</span>
              <span className="finding-message">{f.message}</span>
              {f.at.length > 0 && (
                <button
                  type="button"
                  className="link-button"
                  aria-pressed={shown === index}
                  title="Outline it in the 3D view, seen through what is in front, and point the camera at it"
                  onClick={() => show(index, f.at)}
                >
                  {shown === index ? "Hide in the view" : "Show in the view"}
                </button>
              )}
              {f.objectid !== undefined && f.objectid !== props.objectid && (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => f.objectid && props.onLocate(f.objectid)}
                >
                  Select {f.objectid}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Provenance(props: { readonly provenance: FeatureProvenance }) {
  const p = props.provenance;
  const rows: [string, string | undefined][] = [
    ["Created", formatDate(p.creationDate)],
    [
      "Last modified",
      p.lastModificationDate === undefined
        ? undefined
        : `${formatDate(p.lastModificationDate)}${p.updatingPerson === undefined ? "" : ` · ${p.updatingPerson}`}`,
    ],
    ["Reason", p.reasonForUpdate],
    ["Lineage", p.lineage],
    ["Valid from", formatDate(p.validFrom)],
    ["Valid to", formatDate(p.validTo)],
  ];
  const known = rows.filter((row): row is [string, string] => row[1] !== undefined);
  if (known.length === 0) return <p className="empty">The database records no provenance.</p>;
  return (
    <Sheet>
      {known.map(([term, value]) => (
        <SheetRow key={term} term={term} value={value} />
      ))}
    </Sheet>
  );
}

/** Width × depth × height of the box around a feature, in the CRS's units (metres). */
function extent({ min, max }: Envelope): string {
  const [w, d, h] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map((n) => n.toFixed(1));
  return `${w} × ${d} × ${h} m`;
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const formatDate = (iso: string | undefined) =>
  iso === undefined ? undefined : dateFormat.format(new Date(iso));
