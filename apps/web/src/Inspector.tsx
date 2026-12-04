import {
  collectEdits,
  type Envelope,
  type FeatureDetail,
  type FeatureProvenance,
  type FeatureVersionRecord,
  MAX_OBJECTIDS,
  type NewFeature,
  type PropertyInput,
  type PropertyValue,
  valueOrigin,
} from "@gromatica/core";
import { label, unitSymbol } from "@gromatica/schema";
import { type ReactNode, useEffect, useState } from "react";
import { type Resource, useResource } from "./api.ts";
import type { ClassPropertyView, StoredFinding } from "./api-types.ts";
import type { Member } from "./Completeness.tsx";
import { type Editing, type FormRegistry, useEditing } from "./editing.tsx";
import { FindingMark, findingLabel, propertyOf, useOpenFindings } from "./findings.tsx";
import { CityGmlName, nameHint, Term, useOptionLabel } from "./help.tsx";
import { PropertyEditor } from "./PropertyEditor.tsx";
import { ErrorState, Skeleton } from "./states.tsx";
import { type Generator, generatorOf, readToolInputs } from "./tool-inputs.ts";
import { Versions } from "./Versions.tsx";
import { planArea } from "./viewport/sketch.ts";

/** Read-only view of one feature: properties as the registry describes them, plus provenance. */
export function Inspector(props: {
  /** The selected feature; undefined when nothing is selected. */
  readonly feature: Resource<FeatureDetail> | undefined;
  readonly onSelect: (id: number) => void;
  /** Show the current version of a feature, by objectid. */
  readonly onShowCurrent: (objectid: string) => void;
  /** No change set is open: ask for one in place, then go on with `then`. */
  readonly onNeedChangeSet: (purpose: string, then: () => void) => void;
}) {
  const { feature } = props;

  if (feature === undefined) {
    return <p className="empty">Select a feature to see its properties, sources and history.</p>;
  }
  if (feature.status === "loading") return <Skeleton lines={8} />;
  if (feature.status === "error") {
    return <ErrorState what="this feature" message={feature.message} retry={feature.retry} />;
  }

  const detail = feature.data;
  return (
    <div className="inspector-body">
      <header>
        <h3 className="feature-title">{detail.name ?? detail.objectid}</h3>
        <p className="muted" title={nameHint(detail.className, detail.classDescription)}>
          {label(detail.className)} <CityGmlName name={detail.className} className="muted" />
        </p>
      </header>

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

      <FeatureFindings objectid={detail.objectid} />

      <Properties
        detail={detail}
        onSelect={props.onSelect}
        onNeedChangeSet={props.onNeedChangeSet}
      />

      <Section title="Where it comes from">
        <Provenance provenance={detail.provenance} />
        <details className="inspector-more">
          <summary>Identifiers</summary>
          <dl className="properties">
            <Row term="Object ID" value={<code>{detail.objectid}</code>} />
            {detail.identifier !== undefined && (
              <Row term="Identifier" value={<code>{detail.identifier}</code>} />
            )}
          </dl>
        </details>
      </Section>

      <Section title="Versions">
        <Versions objectid={detail.objectid} onSelect={props.onSelect} />
      </Section>
    </div>
  );
}

/**
 * Properties grouped by name, under two headings (docs/ux/guidelines.md, "Attributes read as a
 * schema"): attributes, and geometry and parts. A property holding geometries or features the
 * feature contains is a part; the storage says so, not a list of CityGML names. With a change
 * set open, editable ones can be changed in place; pending values show as drafts until the
 * change set is committed. Unset optional properties stay out of the way until added.
 */
/**
 * A feature created in the open change set: its attributes, editable as any feature's, and
 * the shape the tool made, which the same tool can reshape. It is in the model once committed.
 */
export function NewFeatureInspector(props: {
  readonly feature: NewFeature;
  /** Point the 3D view at it. */
  readonly onShow: () => void;
  /** Open the tool that made it on the inputs it was made with. */
  readonly onReshape: (generator: Generator) => void;
}) {
  const editing = useEditing();
  const { objectid, className } = props.feature;
  const generator =
    editing.open === undefined
      ? undefined
      : generatorOf(editing.open.changeSet.operations, objectid);
  const made = readToolInputs(generator);
  const name = label(className);
  // Nothing of it is in the database yet: every value it has is an edit of the change set.
  const detail: FeatureDetail = { id: 0, objectid, className, provenance: {}, properties: [] };
  const metres = (text: string) => `${Number(text).toFixed(2)} m`;
  return (
    <div className="inspector-body">
      <header>
        <h3 className="feature-title">New {name.toLowerCase()}</h3>
        <p className="muted">
          {name} <CityGmlName name={className} className="muted" /> · in the model once the change
          set is committed
        </p>
      </header>

      <FeatureFindings objectid={objectid} />

      <Properties detail={detail} onSelect={() => undefined} onNeedChangeSet={() => undefined} />

      <Section title="Shape">
        {made === undefined ? (
          <p className="muted">
            Made by {generator?.tool ?? "an import"}; its shape is changed there, not here.
          </p>
        ) : (
          <dl className="properties">
            <Row
              term={made.kind === "area" ? "Outline" : "Footprint"}
              value={`${planArea(made.points).toFixed(1)} m² · ${made.points.length} corners`}
            />
            {made.kind === "building" ? (
              <>
                <Row
                  term="Roof"
                  value={made.shape.roof[0]?.toUpperCase() + made.shape.roof.slice(1)}
                />
                <Row
                  term="Heights"
                  hint="Ground height in the database CRS; eaves and ridge above the ground"
                  value={[
                    `ground ${metres(made.shape.base)}`,
                    `${made.shape.roof === "flat" ? "height" : "eaves"} ${metres(made.shape.eaves)}`,
                    ...(made.shape.roof === "flat" ? [] : [`ridge ${metres(made.shape.ridge)}`]),
                  ].join(" · ")}
                />
                <Row term="Level of detail" value={`LoD ${made.shape.lod}`} />
              </>
            ) : (
              <>
                <Row term="Height" value={metres(made.shape.base)} />
                <Row term="Level of detail" value={`LoD ${made.shape.areaLod}`} />
              </>
            )}
          </dl>
        )}
        <div className="editor-actions">
          {made !== undefined && generator !== undefined && editing.canEdit && (
            <button
              type="button"
              className="button"
              disabled={editing.busy}
              onClick={() => props.onReshape(generator)}
            >
              Reshape
            </button>
          )}
          <button type="button" className="button" onClick={props.onShow}>
            Show in 3D
          </button>
          {editing.canEdit && (
            <button
              type="button"
              className="link-button"
              disabled={editing.busy}
              onClick={() => void editing.revertCreation(objectid)}
            >
              Remove from change set
            </button>
          )}
        </div>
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
  readonly onShow: () => void;
  readonly onClear: () => void;
  readonly onNeedChangeSet: (purpose: string, then: () => void) => void;
}) {
  const { members } = props;
  const editing = useEditing();
  const optionLabel = useOptionLabel();
  const [adding, setAdding] = useState<string>();
  const byClass = Map.groupBy(members, (m) => m.className);
  const views = useClassViews([...byClass.keys()]);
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

  return (
    <div className="inspector-body">
      <header>
        <h3 className="feature-title">{members.length.toLocaleString()} features selected</h3>
        <p className="muted">
          {[...byClass]
            .map(([className, list]) => `${label(className)} ${list.length}`)
            .join(" · ")}
        </p>
      </header>

      <Section
        title={`Attributes · set on all ${members.length.toLocaleString()}`}
        aside={
          editing.person !== undefined && editing.open === undefined ? (
            <button
              type="button"
              className="link-button section-action"
              onClick={() => props.onNeedChangeSet("Editing values", () => undefined)}
            >
              Start a change set to edit
            </button>
          ) : undefined
        }
      >
        {tooMany && (
          <p className="notice" role="note">
            One edit takes at most {MAX_OBJECTIDS.toLocaleString()} features: select fewer.
          </p>
        )}
        {shared.length > 0 && (
          <dl className="properties">
            {shared.map(({ view, values }) => (
              <div key={view.name} className="property draft">
                <dt>
                  {label(view.name)} <CityGmlName name={view.name} />
                  {editing.canEdit && (
                    <button
                      type="button"
                      className="link-button property-action"
                      title="Drop this edit from all of them"
                      onClick={() => void editing.revertProperty(objectids, view.name)}
                    >
                      Undo
                    </button>
                  )}
                </dt>
                <dd className="property-values">
                  <span className="status-chip status-draft">draft</span>
                  {values.map((value, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: draft values have no identity.
                    <InputValue key={i} value={value} registry={editing.registry} top={view.name} />
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {addingView !== undefined && editing.registry !== undefined ? (
          <div className="property editing">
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
            <select
              className="input add-property"
              aria-label="Set a property on all of them"
              value=""
              onChange={(e) => setAdding(e.target.value)}
            >
              <option value="" disabled>
                Set a property on all…
              </option>
              {common.map((v) => (
                <option key={v.name} value={v.name}>
                  {optionLabel(v.name)}
                  {v.required === true ? " (required)" : ""}
                </option>
              ))}
            </select>
          )
        )}
        {views === undefined && <Skeleton lines={2} />}
      </Section>

      <div className="editor-actions">
        <button type="button" className="button" onClick={props.onShow}>
          Show in 3D
        </button>
        <button type="button" className="link-button" onClick={props.onClear}>
          Clear the selection
        </button>
      </div>
    </div>
  );
}

/** The property views of some classes, by class, once all are loaded. */
function useClassViews(
  classNames: readonly string[],
): ReadonlyMap<string, readonly ClassPropertyView[]> | undefined {
  const key = classNames.join(" ");
  const [views, setViews] = useState<ReadonlyMap<string, readonly ClassPropertyView[]>>();
  useEffect(() => {
    let current = true;
    setViews(undefined);
    const names = key.split(" ").filter((n) => n !== "");
    void Promise.all(
      names.map(async (name) => {
        const response = await fetch(
          `/api/registry/classes/${encodeURIComponent(name)}/properties`,
        );
        return [name, response.ok ? ((await response.json()) as ClassPropertyView[]) : []] as const;
      }),
    ).then((loaded) => current && setViews(new Map(loaded)));
    return () => {
      current = false;
    };
  }, [key]);
  return views;
}

function Properties(props: {
  readonly detail: FeatureDetail;
  readonly onSelect: (id: number) => void;
  readonly onNeedChangeSet: (purpose: string, then: () => void) => void;
}) {
  const { detail } = props;
  const editing = useEditing();
  const optionLabel = useOptionLabel();
  const views = useResource<ClassPropertyView[]>(
    `/registry/classes/${encodeURIComponent(detail.className)}/properties`,
  );
  const [editingName, setEditingName] = useState<string>();
  const [adding, setAdding] = useState<string>();
  const findings = useOpenFindings().get(detail.objectid) ?? [];
  const history = useResource<FeatureVersionRecord[]>(
    `/history?objectid=${encodeURIComponent(detail.objectid)}`,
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
  const viewOf = (name: string) =>
    views?.status === "ok" ? views.data.find((v) => v.name === name) : undefined;
  // Schema order, not row order: a commit copies rows, so their ids say nothing.
  const order = (name: string) => {
    const index = views?.status === "ok" ? views.data.findIndex((v) => v.name === name) : -1;
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  const names = [
    ...new Set([...byName.keys(), ...pending.keys(), ...(adding ? [adding] : [])]),
  ].sort((a, b) => order(a) - order(b));
  // Required ones first, so the profile's asks are at hand.
  const addable =
    views?.status === "ok"
      ? views.data
          .filter((v) => v.editable !== undefined && !names.includes(v.name))
          .sort((a, b) => Number(b.required === true) - Number(a.required === true))
      : [];
  const missing =
    current && views?.status === "ok"
      ? views.data.filter(
          (v) =>
            v.required === true &&
            (byName.get(v.name) ?? []).length === 0 &&
            (pending.get(v.name)?.length ?? 0) === 0,
        )
      : [];

  const save = async (name: string, values: readonly PropertyInput[]) => {
    if (await editing.setProperty([detail.objectid], name, values)) {
      setEditingName(undefined);
      setAdding(undefined);
    }
  };

  const isPart = (name: string) =>
    (byName.get(name) ?? []).some(
      (v) =>
        v.reference?.kind === "geometry" ||
        (v.reference?.kind === "feature" && v.reference.relation === "contains"),
    );
  const attributes = names.filter((name) => !isPart(name));
  const parts = names.filter(isPart);

  const row = (name: string) => {
    const values = byName.get(name) ?? [];
    const draft = pending.get(name);
    const view = viewOf(name);
    const canChange = editable && view?.editable !== undefined;
    if ((editingName === name || adding === name) && view && editing.registry) {
      return (
        <div key={name} className="property editing">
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
      <PropertyGroup
        key={name}
        name={name}
        description={view?.description ?? values[0]?.description}
        values={values}
        draft={draft}
        findings={findings.filter((f) => propertyOf(f) === name)}
        origin={originOf(name)}
        editing={editing}
        onSelect={props.onSelect}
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
        title="Attributes"
        aside={
          current && editing.person !== undefined && editing.open === undefined ? (
            <button
              type="button"
              className="link-button section-action"
              onClick={() => props.onNeedChangeSet("Editing values", () => undefined)}
            >
              Start a change set to edit
            </button>
          ) : undefined
        }
      >
        {attributes.length === 0 && missing.length === 0 && (
          <p className="empty">No attributes are set.</p>
        )}
        <dl className="properties">{attributes.map(row)}</dl>
        {missing.length > 0 && (
          <p className="required-missing">
            <span className="required-missing-label">Missing</span>{" "}
            {missing.map((v, i) => (
              <span key={v.name}>
                {i > 0 && ", "}
                {editable && v.editable !== undefined && adding === undefined ? (
                  <button type="button" className="link-button" onClick={() => setAdding(v.name)}>
                    {label(v.name)}
                  </button>
                ) : (
                  label(v.name)
                )}
              </span>
            ))}{" "}
            <span className="muted">required by the profile “{editing.profile?.title}”</span>
          </p>
        )}
        {editable && addable.length > 0 && adding === undefined && (
          <select
            className="input add-property"
            aria-label="Add a property"
            value=""
            onChange={(e) => setAdding(e.target.value)}
          >
            <option value="" disabled>
              Add a property…
            </option>
            {addable.map((v) => (
              <option key={v.name} value={v.name}>
                {optionLabel(v.name)}
                {v.required === true ? " (required)" : ""}
              </option>
            ))}
          </select>
        )}
      </Section>

      {(parts.length > 0 || detail.envelope !== undefined) && (
        <Section title="Geometry and parts">
          <dl className="properties">
            {parts.map(row)}
            {detail.envelope !== undefined && (
              <Row
                term="Extent"
                hint="Width × depth × height of the bounding box, in the database CRS units"
                value={extent(detail.envelope)}
              />
            )}
          </dl>
        </Section>
      )}
    </>
  );
}

function PropertyGroup(props: {
  readonly name: string;
  readonly description: string | undefined;
  readonly values: readonly PropertyValue[];
  readonly draft: readonly PropertyInput[] | undefined;
  readonly findings: readonly StoredFinding[];
  readonly origin: Origin;
  readonly editing: Editing;
  readonly onSelect: (id: number) => void;
  readonly onEdit?: () => void;
  readonly onUndo?: () => void;
}) {
  const { registry } = props.editing;
  const { draft } = props;
  const [showOrigin, setShowOrigin] = useState(false);
  return (
    <div className={`property${draft === undefined ? "" : " draft"}`}>
      <dt>
        <button
          type="button"
          className="property-label"
          title={`${nameHint(props.name, props.description)}. Click to see where the value comes from.`}
          aria-expanded={showOrigin}
          onClick={() => setShowOrigin(!showOrigin)}
        >
          {label(props.name)}
        </button>
        <CityGmlName name={props.name} />
        <FindingMark findings={props.findings} />
        {props.onEdit !== undefined && (
          <button type="button" className="link-button property-action" onClick={props.onEdit}>
            Edit
          </button>
        )}
        {props.onUndo !== undefined && (
          <button
            type="button"
            className="link-button property-action"
            title="Drop this edit from the change set"
            onClick={props.onUndo}
          >
            Undo
          </button>
        )}
      </dt>
      {showOrigin && (
        <dd className="property-origin">
          <OriginNote
            origin={props.origin}
            draftIn={draft === undefined ? undefined : props.editing.open?.changeSet.intent}
          />
        </dd>
      )}
      {props.findings.map((f) => (
        <dd key={f.id} className={`property-finding severity-${f.severity}`}>
          <span className="finding-severity">{findingLabel(f)}</span> {f.message}
        </dd>
      ))}
      {draft === undefined ? (
        <Values values={props.values} onSelect={props.onSelect} />
      ) : (
        <>
          <dd className="property-values">
            <span className="status-chip status-draft">draft</span>
            {draft.length === 0 ? (
              <span className="muted">removed</span>
            ) : (
              draft.map((value, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: draft values have no identity.
                <InputValue key={i} value={value} registry={registry} top={props.name} />
              ))
            )}
          </dd>
          {props.values.length > 0 && (
            <dd className="property-values muted">
              was{" "}
              {props.values.map((p) => (
                <PropertyContent key={p.id} property={p} onSelect={props.onSelect} />
              ))}
            </dd>
          )}
        </>
      )}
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

function Section(props: {
  readonly title: string;
  readonly aside?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="inspector-section">
      <h4 className="section-title">
        {props.title}
        {props.aside}
      </h4>
      {props.children}
    </section>
  );
}

function Row(props: { readonly term: string; readonly hint?: string; readonly value: ReactNode }) {
  return (
    <div className="property">
      <dt title={props.hint}>{props.term}</dt>
      <dd>{props.value}</dd>
    </div>
  );
}

/** Many related features read as a summary by class first; the full list is one click away. */
const SUMMARY_FROM = 4;

function Values(props: {
  readonly values: readonly PropertyValue[];
  readonly onSelect: (id: number) => void;
}) {
  const [all, setAll] = useState(false);
  const { values } = props;
  const related = values.every((v) => v.reference?.kind === "feature" && v.children.length === 0);
  if (related && values.length >= SUMMARY_FROM && !all) {
    const counts = Map.groupBy(values, (v) =>
      v.reference?.kind === "feature" ? v.reference.feature.className : "",
    );
    return (
      <dd className="property-values">
        {[...counts]
          .map(([className, list]) => plural(list.length, label(className).toLowerCase()))
          .join(", ")}{" "}
        <button type="button" className="link-button" onClick={() => setAll(true)}>
          Show all {values.length}
        </button>
      </dd>
    );
  }
  return values.map((p) => (
    <dd key={p.id} className="property-values">
      <PropertyContent property={p} onSelect={props.onSelect} />
      {p.children.length > 0 && (
        <dl className="properties nested">
          {p.children.map((child) => (
            <Property key={child.id} property={child} onSelect={props.onSelect} />
          ))}
        </dl>
      )}
    </dd>
  ));
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

function Property(props: {
  readonly property: PropertyValue;
  readonly onSelect: (id: number) => void;
}) {
  const { property } = props;
  return (
    <div className="property">
      <dt title={nameHint(property.name, property.description)}>
        {label(property.name)}
        <CityGmlName name={property.name} />
      </dt>
      <dd>
        <PropertyContent property={property} onSelect={props.onSelect} />
        {property.children.length > 0 && (
          <dl className="properties nested">
            {property.children.map((child) => (
              <Property key={child.id} property={child} onSelect={props.onSelect} />
            ))}
          </dl>
        )}
      </dd>
    </div>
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
          {isCode(props.property, registry) && (
            <span
              className="muted"
              title="No registered code list defines this code, so its meaning cannot be shown"
            >
              {" "}
              · <Term topic="codelist">code list</Term> unknown
            </span>
          )}
        </span>
      )}
      {reference?.kind === "feature" && (
        <button
          type="button"
          className="link-button"
          onClick={() => props.onSelect(reference.feature.id)}
          title={`${reference.relation === "contains" ? "Contained" : "Related"} feature ${reference.feature.objectid}`}
        >
          {label(reference.feature.className)} ·{" "}
          {reference.feature.name ?? reference.feature.objectid}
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

/** A value of a code type (one whose qualifiers name a code list), by the registry. */
function isCode(property: PropertyValue, registry: FormRegistry | undefined): boolean {
  const type = property.type === undefined ? undefined : registry?.types.get(property.type);
  return type?.qualifiers.some((q) => q.namesCodelist === true) ?? false;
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
      <>Where this value comes from could not be looked up; see History below.</>
    );
  }
  if (origin.version === undefined) {
    return <>Where this value comes from could not be looked up; see History below.</>;
  }
  const { changeSet, creationDate, reasonForUpdate } = origin.version;
  if (changeSet === undefined) {
    return (
      <>
        From the data Gromatica started with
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
  if (findings.length === 0) return null;
  return (
    <Section title="Findings">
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

function Provenance(props: { readonly provenance: FeatureProvenance }) {
  const p = props.provenance;
  const rows: [string, string | undefined][] = [
    ["Created", formatDate(p.creationDate)],
    ["Last modified", formatDate(p.lastModificationDate)],
    ["Updated by", p.updatingPerson],
    ["Reason for update", p.reasonForUpdate],
    ["Lineage", p.lineage],
    ["Valid from", formatDate(p.validFrom)],
    ["Valid to", formatDate(p.validTo)],
    ["Terminated", formatDate(p.terminationDate)],
  ];
  const known = rows.filter((row): row is [string, string] => row[1] !== undefined);
  if (known.length === 0) return <p className="empty">The database records no provenance.</p>;
  return (
    <dl className="properties">
      {known.map(([term, value]) => (
        <Row key={term} term={term} value={value} />
      ))}
    </dl>
  );
}

function extent({ min, max }: Envelope): string {
  return [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map((d) => d.toFixed(2)).join(" × ");
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const formatDate = (iso: string | undefined) =>
  iso === undefined ? undefined : dateFormat.format(new Date(iso));
