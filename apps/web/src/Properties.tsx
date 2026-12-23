/**
 * A feature's properties as the inspector lists them: rows grouped as a schema, their
 * details and origin, and the way to add or change one (ADR-0002).
 */
import {
  collectEdits,
  type Envelope,
  type FeatureDetail,
  type FeatureVersionRecord,
  type PropertyInput,
  type PropertyValue,
  valueOrigin,
} from "@epsq/core";
import { faceOf, label } from "@epsq/schema";
import { useState } from "react";
import { useResource } from "./api.ts";
import type { ClassPropertyView, DefectLines, StoredFinding } from "./api-types.ts";
import type { Member } from "./Completeness.tsx";
import { Evidence } from "./compare.tsx";
import { type Editing, useEditing } from "./editing.tsx";
import { FacadeImages } from "./FacadeImages.tsx";
import { StandardLink } from "./face.tsx";
import { findingLabel, propertyOf, useOpenFindings } from "./findings.tsx";
import { useHelp, useOptionLabel } from "./help.tsx";
import { Icon } from "./icons.tsx";
import { Chip, formatDate, IconButton, Section, Sheet, SheetRow } from "./inspector-parts.tsx";
import { PropertyEditor } from "./PropertyEditor.tsx";
import {
  InputValue,
  PropertyContent,
  PropertyTerm,
  plural,
  relatedFeature,
  toInput,
  Values,
} from "./PropertyValues.tsx";
import { ShapeCheck } from "./ShapeCheck.tsx";
import { Skeleton } from "./states.tsx";

/** "Add a property…": a choice of properties, required ones marked. */
export function AddProperty(props: {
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
export function Properties(props: {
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
        {...(current && detail.id !== 0 ? { owner: detail.id } : {})}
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
        <FacadeImages
          key={detail.objectid}
          objectid={detail.objectid}
          onNeedChangeSet={props.onNeedChangeSet}
        />
      )}
    </>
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
  /** The current feature these are properties of: its full list of surfaces says how they face. */
  readonly owner?: number;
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
              {...(props.owner === undefined ? {} : { owner: props.owner })}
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
        <OriginNote property={props.name} origin={props.origin} draftIn={props.draftIn} />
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

type Origin =
  | { readonly status: "loading" | "error" }
  | { readonly status: "ok"; readonly version: FeatureVersionRecord | undefined };

/** Where a value comes from (guidelines, interaction rule 3): change set, author, sources. */
function OriginNote(props: {
  readonly property: string;
  readonly origin: Origin;
  readonly draftIn: string | undefined;
}) {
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
  const evidence = changeSet.evidence[props.property];
  return (
    <>
      Set by {changeSet.committedBy} on {formatDate(changeSet.committedAt)} in “{changeSet.intent}”.{" "}
      {changeSet.sources.length > 0 &&
        `Source${changeSet.sources.length === 1 ? "" : "s"}: ${changeSet.sources.map((s) => s.title).join(", ")}.`}
      {evidence !== undefined && <Evidence>{evidence}</Evidence>}
    </>
  );
}

/** Width × depth × height of the box around a feature, in the CRS's units (metres). */
function extent({ min, max }: Envelope): string {
  const [w, d, h] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map((n) => n.toFixed(1));
  return `${w} × ${d} × ${h} m`;
}
