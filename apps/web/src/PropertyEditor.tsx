import type { NamedPropertyInput, PropertyInput } from "@epsq/core";
import type { PropertyView, TypeView } from "@epsq/schema";
import { label } from "@epsq/schema";
import { type ReactNode, useId, useState } from "react";
import type { FormRegistry } from "./editing.tsx";

/** Most levels of parts a form shows; deeper complex types are edited elsewhere. */
const MAX_DEPTH = 3;
const OTHER = "\u0000other";

/**
 * A form for every value of one property, generated from its data type alone: own value,
 * qualifiers and parts come from the registry (ADR-0002). Saving replaces all values.
 */
export function PropertyEditor(props: {
  readonly property: PropertyView;
  readonly registry: FormRegistry;
  readonly initial: readonly PropertyInput[];
  readonly busy: boolean;
  /** Text of the save button; says how far the edit reaches when it is not one feature. */
  readonly saveLabel?: string;
  readonly onSave: (values: readonly PropertyInput[]) => void;
  readonly onCancel: () => void;
}) {
  const { property, registry } = props;
  const type = property.type ?? "";
  const [values, setValues] = useState<PropertyInput[]>(() =>
    props.initial.length > 0 ? [...props.initial] : [blank(registry, type)],
  );
  const replace = (index: number, value: PropertyInput) =>
    setValues(values.map((v, i) => (i === index ? value : v)));

  return (
    <form
      className="property-editor"
      aria-label={`Edit ${label(property.name)}`}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave(values.map(clean));
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        props.onCancel();
      }}
    >
      {values.map((value, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: values have no identity until saved.
        <fieldset key={index} className="value-fields">
          <legend className="muted">
            {values.length > 1 ? `Value ${index + 1}` : label(property.name)}
          </legend>
          <ValueFields
            registry={registry}
            value={value}
            onChange={(v) => replace(index, v)}
            depth={0}
            defaultCodeList={registry.defaultCodeLists[property.name]}
          />
          {values.length > 1 && (
            <button
              type="button"
              className="link-button"
              onClick={() => setValues(values.filter((_, i) => i !== index))}
            >
              Remove this value
            </button>
          )}
        </fieldset>
      ))}
      <div className="editor-actions">
        <button
          type="button"
          className="link-button"
          onClick={() => setValues([...values, blank(registry, type)])}
        >
          Add another value
        </button>
        <span className="spacer" />
        <button type="button" className="button" onClick={props.onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="button"
          disabled={props.busy}
          title="Remove every value of this property"
          onClick={() => props.onSave([])}
        >
          Remove property
        </button>
        <button type="submit" className="button primary" disabled={props.busy}>
          {props.saveLabel ?? "Save to change set"}
        </button>
      </div>
    </form>
  );
}

function ValueFields(props: {
  readonly registry: FormRegistry;
  readonly value: PropertyInput;
  readonly onChange: (value: PropertyInput) => void;
  readonly depth: number;
  /** The profile's code list for codes without a code space, for a top-level value. */
  readonly defaultCodeList?: string | undefined;
}) {
  const { registry, value, onChange } = props;
  const type = registry.types.get(value.type);
  if (type === undefined) return <p className="error-state">Unknown data type {value.type}.</p>;
  const qualifier = (name: string) => value.qualifiers?.[name] ?? "";
  const setQualifier = (name: string, text: string) => {
    const { [name]: _, ...rest } = value.qualifiers ?? {};
    onChange({ ...value, qualifiers: text === "" ? rest : { ...rest, [name]: text } });
  };
  const codeSpaceQualifier = type.qualifiers.find((q) => q.namesCodelist === true);
  const codelist =
    codeSpaceQualifier === undefined
      ? undefined
      : registry.codelists.get(qualifier(codeSpaceQualifier.name) || (props.defaultCodeList ?? ""));

  return (
    <div className="fields">
      {codeSpaceQualifier !== undefined && (
        <CodeSpaceField
          registry={registry}
          defaultCodeList={props.defaultCodeList}
          name={codeSpaceQualifier.name}
          value={qualifier(codeSpaceQualifier.name)}
          onChange={(text) => setQualifier(codeSpaceQualifier.name, text)}
        />
      )}
      {type.valueType !== undefined &&
        (codelist !== undefined ? (
          <Field label="Code" hint={type.description}>
            {(id) => (
              <select
                id={id}
                className="input"
                required
                // A code from another code space is not in this list: make the person choose.
                value={
                  codelist.entries.some((e) => e.code === String(value.value))
                    ? String(value.value)
                    : ""
                }
                onChange={(e) => onChange({ ...value, value: e.target.value })}
              >
                <option value="" disabled>
                  Choose one of {codelist.entries.length} codes
                </option>
                {codelist.entries.map((entry) => (
                  <option key={entry.code} value={entry.code}>
                    {entry.definition ?? entry.code} ({entry.code})
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : (
          <ValueInput type={type} value={value} onChange={onChange} />
        ))}
      {type.qualifiers
        .filter((q) => q !== codeSpaceQualifier)
        .map((q) => (
          <Field key={q.name} label={label(q.name)}>
            {(id) => (
              <input
                id={id}
                className="input"
                value={qualifier(q.name)}
                onChange={(e) => setQualifier(q.name, e.target.value)}
              />
            )}
          </Field>
        ))}
      {props.depth < MAX_DEPTH && type.parts.length > 0 && (
        <Parts
          registry={registry}
          type={type}
          value={value}
          onChange={onChange}
          depth={props.depth}
        />
      )}
    </div>
  );
}

/** The parts of a complex type: the main one always, the others on request. */
function Parts(props: {
  readonly registry: FormRegistry;
  readonly type: TypeView;
  readonly value: PropertyInput;
  readonly onChange: (value: PropertyInput) => void;
  readonly depth: number;
}) {
  const { registry, type, value, onChange } = props;
  const children = value.children ?? [];
  const setChildren = (next: NamedPropertyInput[]) => onChange({ ...value, children: next });
  const editable = type.parts.filter((p) => p.editable !== undefined && p.type !== undefined);
  const missing = editable.filter((p) => !children.some((c) => c.name === p.name));

  return (
    <div className="parts">
      {children.map((child) => {
        const part = type.parts.find((p) => p.name === child.name);
        const main = child.name === type.mainPart;
        return (
          <fieldset key={child.name} className="value-fields nested">
            <legend title={part?.description}>
              {label(child.name)}
              {main && <span className="muted"> · required</span>}
            </legend>
            <ValueFields
              registry={registry}
              value={child}
              onChange={(next) =>
                setChildren(
                  children.map((c) => (c.name === child.name ? { ...next, name: c.name } : c)),
                )
              }
              depth={props.depth + 1}
            />
            {!main && (
              <button
                type="button"
                className="link-button"
                onClick={() => setChildren(children.filter((c) => c.name !== child.name))}
              >
                Remove {label(child.name).toLowerCase()}
              </button>
            )}
          </fieldset>
        );
      })}
      {missing.length > 0 && (
        <select
          className="input"
          aria-label={`Add a part of ${label(type.name)}`}
          value=""
          onChange={(e) => {
            const part = editable.find((p) => p.name === e.target.value);
            if (part?.type !== undefined) {
              setChildren([...children, { name: part.name, ...blank(registry, part.type) }]);
            }
          }}
        >
          <option value="" disabled>
            Add a part…
          </option>
          {missing.map((p) => (
            <option key={p.name} value={p.name}>
              {label(p.name)}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

function ValueInput(props: {
  readonly type: TypeView;
  readonly value: PropertyInput;
  readonly onChange: (value: PropertyInput) => void;
}) {
  const { type, value, onChange } = props;
  const set = (v: PropertyInput["value"]) => {
    const { value: _, ...rest } = value;
    onChange(v === undefined ? rest : { ...rest, value: v });
  };
  return (
    <Field label="Value" hint={type.description}>
      {(id) => {
        switch (type.valueType) {
          case "boolean":
            return (
              <input
                id={id}
                type="checkbox"
                checked={value.value === true}
                onChange={(e) => set(e.target.checked)}
              />
            );
          case "integer":
          case "double":
            return (
              <input
                id={id}
                className="input"
                type="number"
                required
                step={type.valueType === "integer" ? 1 : "any"}
                value={typeof value.value === "number" ? value.value : ""}
                onChange={(e) => set(e.target.value === "" ? undefined : Number(e.target.value))}
              />
            );
          case "timestamp":
            return (
              <input
                id={id}
                className="input"
                type="date"
                required
                value={typeof value.value === "string" ? value.value.slice(0, 10) : ""}
                onChange={(e) => set(e.target.value)}
              />
            );
          default:
            return (
              <input
                id={id}
                className="input"
                required
                value={typeof value.value === "string" ? value.value : ""}
                onChange={(e) => set(e.target.value)}
              />
            );
        }
      }}
    </Field>
  );
}

/** Who publishes a code list, from its URL: lists of one type by two authorities differ by it. */
function authority(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Code space: a registered codelist (then codes are picked from it), another URI, or none. */
function CodeSpaceField(props: {
  readonly registry: FormRegistry;
  readonly defaultCodeList: string | undefined;
  readonly name: string;
  readonly value: string;
  readonly onChange: (text: string) => void;
}) {
  const known = props.value === "" || props.registry.codelists.has(props.value);
  const [other, setOther] = useState(!known);
  return (
    <Field label="Codelist" hint="Where the code is defined: its code space">
      {(id) => (
        <span className="field-row">
          <select
            id={id}
            className="input"
            value={other ? OTHER : props.value}
            onChange={(e) => {
              setOther(e.target.value === OTHER);
              props.onChange(e.target.value === OTHER ? "" : e.target.value);
            }}
          >
            <option value="">
              {props.defaultCodeList === undefined ? "None" : "None: the project's list"}
            </option>
            {[...props.registry.codelists.values()].map((c) => (
              <option key={c.url} value={c.url} title={c.url}>
                {c.types.map(label).join(", ")} · {authority(c.url)}
              </option>
            ))}
            <option value={OTHER}>Another code space…</option>
          </select>
          {other && (
            <input
              className="input"
              aria-label="Code space URI"
              placeholder="https://…"
              value={props.value}
              onChange={(e) => props.onChange(e.target.value)}
            />
          )}
        </span>
      )}
    </Field>
  );
}

function Field(props: {
  readonly label: string;
  readonly hint?: string | undefined;
  readonly children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id} title={props.hint}>
        {props.label}
      </label>
      {props.children(id)}
    </div>
  );
}

/** An empty value of a type, with the main part of a complex type already in place. */
function blank(registry: FormRegistry, typeName: string): PropertyInput {
  const type = registry.types.get(typeName);
  const main = type?.parts.find((p) => p.name === type.mainPart);
  if (main?.type === undefined) return { type: typeName };
  return { type: typeName, children: [{ name: main.name, ...blank(registry, main.type) }] };
}

/** Drop empty qualifiers so they are not stored as empty strings. */
function clean(value: PropertyInput): PropertyInput {
  const qualifiers = Object.fromEntries(
    Object.entries(value.qualifiers ?? {}).filter(([, v]) => v !== ""),
  );
  return {
    type: value.type,
    ...(value.value === undefined ? {} : { value: value.value }),
    ...(Object.keys(qualifiers).length === 0 ? {} : { qualifiers }),
    ...(value.children === undefined || value.children.length === 0
      ? {}
      : { children: value.children.map((c) => ({ ...clean(c), name: c.name })) }),
  };
}
