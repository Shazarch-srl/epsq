/**
 * Before and after, side by side (roadmap R4): stored values as compactly as a change list
 * needs them, where a source states them, and who proposed a change when it was not the person
 * who reviews it.
 */
import type { PropertyValue, Proposer } from "@epsq/core";
import { classLabel, unitSymbol } from "@epsq/schema";

/** One stored value as text: a measure with its unit, a value of parts by its first ones. */
function storedText(value: PropertyValue): string {
  const { reference } = value;
  if (reference?.kind === "feature") {
    return (
      reference.feature.name ??
      `${classLabel(reference.feature.className)} ${reference.feature.objectid}`
    );
  }
  if (reference !== undefined) return reference.kind;
  if (value.value === undefined) {
    // A value made of parts (a height): its first parts, as the inspector summarises it.
    return value.children
      .filter((c) => c.value !== undefined)
      .slice(0, 2)
      .map(storedText)
      .join(" · ");
  }
  if (value.definition !== undefined) return value.definition;
  const unit = value.qualifiers.find((q) => q.name === "uom");
  return unit === undefined ? String(value.value) : `${value.value} ${unitSymbol(unit.value)}`;
}

/** A property's stored values; many referenced features read as their number. */
export function StoredValues(props: { readonly values: readonly PropertyValue[] }) {
  const { values } = props;
  if (values.length === 0) return <span className="muted">none</span>;
  if (values.length > 2 && values.every((v) => v.reference?.kind === "feature")) {
    return <span className="value">{values.length} features</span>;
  }
  return (
    <span className="value">
      {values.map((v, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: values of one property, in their order.
        <span key={i}>
          {i > 0 && ", "}
          {v.definition !== undefined && v.value !== undefined ? (
            // A code by its meaning, as the inspector shows it.
            <>
              {v.definition} <code className="muted">{v.value}</code>
            </>
          ) : (
            storedText(v)
          )}
        </span>
      ))}
    </span>
  );
}

/** Where a source states a value, on its own line, to check it there (ADR-0035). */
export function Evidence(props: { readonly children: string }) {
  return <span className="change-evidence">Evidence: {props.children}</span>;
}

/** "Proposed by …" lines, one per proposer. */
export function Proposers(props: { readonly proposers: readonly Proposer[] }) {
  if (props.proposers.length === 0) return null;
  return (
    <ul className="proposers">
      {props.proposers.map((p) => (
        <li key={JSON.stringify(p)}>
          Proposed by {p.name}
          {p.requestedBy !== undefined && ` for ${p.requestedBy}`}
          {p.instruction !== undefined && <q className="muted">{p.instruction}</q>}
        </li>
      ))}
    </ul>
  );
}
