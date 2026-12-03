import type { Envelope, FeatureDetail, FeatureProvenance, PropertyValue } from "@groma/core";
import type { ReactNode } from "react";
import { useResource } from "./api.ts";
import { label, unitSymbol } from "./labels.ts";
import { ErrorState, Skeleton } from "./states.tsx";

/** Read-only view of one feature: properties as the registry describes them, plus provenance. */
export function Inspector(props: {
  readonly featureId: number | undefined;
  readonly onSelect: (id: number) => void;
}) {
  const feature = useResource<FeatureDetail>(
    props.featureId === undefined ? null : `/features/${props.featureId}`,
  );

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
        <p className="muted" title={detail.classDescription}>
          {label(detail.className)} · <code>{detail.className}</code>
        </p>
      </header>

      <Section title="Properties">
        {detail.properties.length === 0 ? (
          <p className="empty">This feature has no properties.</p>
        ) : (
          <dl className="properties">
            {detail.properties.map((p) => (
              <Property key={p.id} property={p} onSelect={props.onSelect} />
            ))}
          </dl>
        )}
      </Section>

      <Section title="Identity and extent">
        <dl className="properties">
          <Row term="Object ID" value={<code>{detail.objectid}</code>} />
          {detail.identifier !== undefined && (
            <Row term="Identifier" value={<code>{detail.identifier}</code>} />
          )}
          {detail.envelope !== undefined && (
            <Row
              term="Extent"
              hint="Width × depth × height of the bounding box, in the database CRS units"
              value={extent(detail.envelope)}
            />
          )}
        </dl>
      </Section>

      <Section title="Provenance">
        <Provenance provenance={detail.provenance} />
      </Section>
    </div>
  );
}

function Section(props: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="inspector-section">
      <h4 className="section-title">{props.title}</h4>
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

function Property(props: {
  readonly property: PropertyValue;
  readonly onSelect: (id: number) => void;
}) {
  const { property } = props;
  return (
    <div className="property">
      <dt title={property.description}>
        {label(property.name)}
        <span className="property-name">{property.name}</span>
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
          {q.name} {q.value}
        </span>
      ))}
    </>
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
