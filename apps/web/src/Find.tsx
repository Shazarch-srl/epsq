/**
 * The Find panel's filters (roadmap R1): a class, conditions on attributes read from the data,
 * and the area the 3D view shows. They narrow the search box above them; the model tree
 * lists what they find.
 */
import type { ClassCount, ConditionOp } from "@epsq/core";
import type { Vec3 } from "@epsq/geometry";
import { classLabel } from "@epsq/schema";
import { useEffect, useId, useState } from "react";
import { useBeginActivity } from "./activity.tsx";
import { send, useResource } from "./api.ts";
import { useEditing } from "./editing.tsx";
import {
  type AttributeInUse,
  type AttributesInUse,
  activeFilters,
  attributeLabel,
  type Draft,
  type Filters,
  NO_FILTERS,
  OP_LABELS,
  opsFor,
} from "./find-query.ts";
import { Icon } from "./icons.tsx";

export function FindFilters(props: {
  readonly filters: Filters;
  readonly onChange: (filters: Filters) => void;
  /** Classes with current features, offered as the class filter. */
  readonly classes: readonly ClassCount[];
}) {
  const { filters, onChange } = props;
  const attributes = useResource<AttributesInUse>(
    `/features/attributes${
      filters.className === undefined ? "" : `?class=${encodeURIComponent(filters.className)}`
    }`,
    "Loading searchable attributes",
  );
  const known = attributes?.status === "ok" ? attributes.data.attributes : [];
  const sample = attributes?.status === "ok" ? attributes.data.sample : undefined;
  const setCondition = (index: number, draft: Draft | undefined) =>
    onChange({
      ...filters,
      conditions:
        draft === undefined
          ? filters.conditions.filter((_, i) => i !== index)
          : filters.conditions.map((c, i) => (i === index ? draft : c)),
    });

  return (
    <fieldset className="find-filters">
      <legend className="visually-hidden">Filters</legend>
      <label className="field">
        <span>Class</span>
        <select
          className="input"
          value={filters.className ?? ""}
          onChange={(e) =>
            // Attributes differ per class: conditions on the old one would rarely still apply.
            onChange({ ...filters, className: e.target.value || undefined, conditions: [] })
          }
        >
          <option value="">Any class</option>
          {props.classes.map((c) => (
            <option key={c.className} value={c.className}>
              {classLabel(c.className)} ({c.count.toLocaleString()})
            </option>
          ))}
        </select>
      </label>

      <div className="field">
        <span className="field-label">Attributes</span>
        {filters.conditions.map((draft, index) => (
          <Condition
            // biome-ignore lint/suspicious/noArrayIndexKey: conditions have no identity but their place.
            key={index}
            draft={draft}
            attributes={known}
            sampled={sample !== undefined}
            loading={attributes?.status === "loading"}
            onChange={(next) => setCondition(index, next)}
          />
        ))}
        {sample !== undefined && filters.conditions.length > 0 && (
          <p className="muted">
            Attributes and values offered are those of the first {sample.toLocaleString()} features;
            any value can be typed.
          </p>
        )}
        {attributes?.status === "error" && (
          <p className="muted">Could not read the attributes: {attributes.message}</p>
        )}
        <button
          type="button"
          className="link-button find-add"
          onClick={() =>
            onChange({
              ...filters,
              conditions: [...filters.conditions, { property: "", op: "=", value: "" }],
            })
          }
        >
          <Icon name="add" size={16} /> Add a condition
        </button>
      </div>

      <label className="checkbox">
        <input
          type="checkbox"
          checked={filters.inView}
          onChange={(e) => onChange({ ...filters, inView: e.target.checked })}
        />
        Only in the area the 3D view shows
      </label>

      {activeFilters(filters) > 0 && (
        <button type="button" className="link-button" onClick={() => onChange(NO_FILTERS)}>
          Clear the filters
        </button>
      )}
    </fieldset>
  );
}

/** One condition: attribute, comparison, value. */
function Condition(props: {
  readonly draft: Draft;
  readonly attributes: readonly AttributeInUse[];
  /** Read from some features only: counts are left out and values are suggestions. */
  readonly sampled: boolean;
  readonly loading: boolean;
  readonly onChange: (draft: Draft | undefined) => void;
}) {
  const { draft, onChange } = props;
  const { registry } = useEditing();
  const attribute = props.attributes.find((a) => a.property === draft.property);
  // Codes read with the code list the profile gives the property, as the inspector reads them.
  const codes = registry?.codelists.get(registry.defaultCodeLists[draft.property] ?? "");
  const meaning = (code: string) => codes?.entries.find((e) => e.code === code)?.definition;
  const ops = opsFor(attribute);
  const name = draft.property === "" ? "the attribute" : attributeLabel(draft.property);
  const valueless = draft.op === "present" || draft.op === "missing";
  const suggestions = useId();
  return (
    <div className="find-condition">
      <select
        className="input"
        aria-label="Attribute"
        value={draft.property}
        disabled={props.loading}
        onChange={(e) => {
          const next = props.attributes.find((a) => a.property === e.target.value);
          const op = opsFor(next).includes(draft.op) ? draft.op : "=";
          onChange({ property: e.target.value, op, value: "" });
        }}
      >
        <option value="" disabled>
          {props.loading ? "Reading attributes…" : "Attribute…"}
        </option>
        {props.attributes.map((a) => (
          <option key={a.property} value={a.property} title={a.property}>
            {attributeLabel(a.property)}
            {props.sampled ? "" : ` (${a.features.toLocaleString()})`}
          </option>
        ))}
      </select>
      <select
        className="input"
        aria-label={`How ${name} compares`}
        value={draft.op}
        onChange={(e) => onChange({ ...draft, op: e.target.value as ConditionOp })}
      >
        {ops.map((op) => (
          <option key={op} value={op}>
            {OP_LABELS[op]}
          </option>
        ))}
      </select>
      {valueless ? (
        <span />
      ) : attribute?.values !== undefined && !props.sampled ? (
        <select
          className="input"
          aria-label={`Value of ${name}`}
          value={draft.value}
          onChange={(e) => onChange({ ...draft, value: e.target.value })}
        >
          <option value="" disabled>
            Value…
          </option>
          {attribute.values.map((v) => (
            <option key={v} value={v}>
              {meaning(v) === undefined ? v : `${meaning(v)} · ${v}`}
            </option>
          ))}
        </select>
      ) : (
        <input
          className="input"
          aria-label={`Value of ${name}`}
          type={attribute?.numeric && draft.op !== "contains" ? "number" : "text"}
          placeholder="Value"
          value={draft.value}
          list={attribute?.values === undefined ? undefined : suggestions}
          onChange={(e) => onChange({ ...draft, value: e.target.value })}
        />
      )}
      {attribute?.values !== undefined && props.sampled && (
        <datalist id={suggestions}>
          {attribute.values.map((v) => (
            <option key={v} value={v}>
              {meaning(v)}
            </option>
          ))}
        </datalist>
      )}
      <button
        type="button"
        className="icon-button"
        aria-label={`Remove the condition on ${name}`}
        title="Remove this condition"
        onClick={() => onChange(undefined)}
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

/**
 * The box the 3D view shows, in the database CRS, from its Earth-centred centre and
 * half-side; undefined until it is known.
 */
export function useViewBox(
  shown: { readonly centre: Vec3; readonly radius: number } | undefined,
): readonly [number, number, number, number] | undefined {
  const begin = useBeginActivity();
  const [box, setBox] = useState<readonly [number, number, number, number]>();
  const key = shown === undefined ? undefined : `${shown.centre.join(",")}:${shown.radius}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `shown`.
  useEffect(() => {
    if (shown === undefined) return;
    let current = true;
    const end = begin("Preparing the search area");
    void send<{ points: Vec3[] }>("POST", "/transform", {
      to: "database",
      points: [shown.centre],
    })
      .then((sent) => {
        const at = sent.ok ? sent.data.points[0] : undefined;
        if (!current || at === undefined) return;
        const [x, y] = at;
        setBox([x - shown.radius, y - shown.radius, x + shown.radius, y + shown.radius]);
      })
      .finally(end);
    return () => {
      current = false;
      end();
    };
  }, [begin, key]);
  return box;
}
