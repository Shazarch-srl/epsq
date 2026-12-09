/**
 * How property values read in the inspector and the change set: plain, nested, related,
 * coded, or pending.
 */
import {
  type FeatureSummary,
  NAME_PROPERTY,
  type PropertyInput,
  type PropertyValue,
} from "@epsq/core";
import type { ExistingSurface } from "@epsq/geometry";
import { classLabel, classPlural, label, unitSymbol } from "@epsq/schema";
import { useMemo, useState } from "react";
import { useResource } from "./api.ts";
import type { Member } from "./Completeness.tsx";
import { type FormRegistry, useEditing } from "./editing.tsx";
import { ClassTile } from "./face.tsx";
import { CityGmlName, Term } from "./help.tsx";
import { Chip, Sheet, SheetRow } from "./inspector-parts.tsx";
import { surfaceFacts } from "./surface-facts.ts";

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
export function toInput(value: PropertyValue, registry: FormRegistry | undefined): PropertyInput {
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

export function Values(props: {
  readonly values: readonly PropertyValue[];
  readonly onSelect: (id: number) => void;
  /** Given, each class in the summary selects its features (a part's roofs, its walls). */
  readonly onSelectMany?: (members: readonly Member[]) => void;
  /** The current feature that contains them: its full list says how each surface faces. */
  readonly owner?: number;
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
              {list.length}{" "}
              {(list.length === 1 ? classLabel(className) : classPlural(className)).toLowerCase()}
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
  if (related && all && props.owner !== undefined) {
    return <SurfaceList values={values} owner={props.owner} onSelect={props.onSelect} />;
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

/**
 * Contained features in full, each surface with the way it faces and its height: the one
 * thing that tells apart many unnamed surfaces of one class, such as a deck's underside.
 */
function SurfaceList(props: {
  readonly values: readonly PropertyValue[];
  readonly owner: number;
  readonly onSelect: (id: number) => void;
}) {
  const read = useResource<ExistingSurface[]>(
    `/features/${props.owner}/surfaces`,
    "Reading how its surfaces face",
  );
  const facts = useMemo(
    () => (read?.status === "ok" ? surfaceFacts(read.data) : undefined),
    [read],
  );
  return (
    <span className="values stacked">
      {read?.status === "error" && (
        <span className="muted">
          Could not read how they face: {read.message}{" "}
          <button type="button" className="link-button" onClick={read.retry}>
            Try again
          </button>
        </span>
      )}
      {props.values.map((p) => {
        const fact = facts?.get(relatedFeature(p)?.objectid ?? "");
        return (
          <span key={p.id} className="listed-surface">
            <PropertyContent property={p} onSelect={props.onSelect} />
            {fact !== undefined && <span className="muted">{fact}</span>}
          </span>
        );
      })}
    </span>
  );
}

export const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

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

export function PropertyContent(props: {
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

/** A property's plain label, with its CityGML name when the person asked for names. */
export function PropertyTerm(props: { readonly name: string }) {
  return (
    <span className="property-term">
      {label(props.name)}
      <CityGmlName name={props.name} />
    </span>
  );
}

/**
 * The feature a value points at: the value itself, or its one part that is a reference with
 * qualifiers beside it (a group member and its role, ADR-0019).
 */
export function relatedFeature(value: PropertyValue): FeatureSummary | undefined {
  if (value.reference?.kind === "feature") {
    return value.children.length === 0 ? value.reference.feature : undefined;
  }
  const [only, ...more] = value.children.filter((c) => c.reference?.kind === "feature");
  return only?.reference?.kind === "feature" && more.length === 0
    ? only.reference.feature
    : undefined;
}
