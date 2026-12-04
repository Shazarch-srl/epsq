import { type ClassCount, MAX_OBJECTIDS } from "@gromatica/core";
import type { PropertyView } from "@gromatica/schema";
import { label } from "@gromatica/schema";
import { useEffect, useState } from "react";
import { useResource } from "./api.ts";
import { useEditing } from "./editing.tsx";
import { useOptionLabel } from "./help.tsx";
import { PropertyEditor } from "./PropertyEditor.tsx";

type Filter = "all" | "equals" | "missing";

interface Selection {
  readonly total: number;
  readonly objectids: readonly string[];
}

/** Features of a class without a property, to fill it in on all of them. */
export interface MissingPreset {
  readonly className: string;
  readonly property: string;
}

/**
 * Select current features with a query, then set one property on all of them, as a single
 * operation in the open change set (roadmap M1). With `missing`, starts by finding the
 * features of a class that lack a property, ready to set it.
 */
export function BulkEdit(props: { readonly missing?: MissingPreset }) {
  const { missing } = props;
  const editing = useEditing();
  const optionLabel = useOptionLabel();
  const counts = useResource<ClassCount[]>("/features/counts", editing.dataVersion);
  const [className, setClassName] = useState(missing?.className ?? "");
  const views = useResource<PropertyView[]>(
    className === "" ? null : `/registry/classes/${encodeURIComponent(className)}/properties`,
  );
  const [filter, setFilter] = useState<Filter>(missing === undefined ? "all" : "missing");
  const [filterProperty, setFilterProperty] = useState(missing?.property ?? "");
  const [value, setValue] = useState("");
  const [selection, setSelection] = useState<Selection>();
  const [finding, setFinding] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [target, setTarget] = useState(missing?.property ?? "");
  const [done, setDone] = useState<string>();

  const find = async () => {
    const query = new URLSearchParams({ class: className });
    if (filter !== "all") query.set("property", filterProperty);
    if (filter === "equals") query.set("value", value);
    setFinding(true);
    setProblem(undefined);
    setDone(undefined);
    try {
      const response = await fetch(`/api/features/select?${query}`);
      const body = (await response.json()) as Selection & { error?: string };
      if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
      setSelection(body);
    } catch (error: unknown) {
      setProblem(`Could not run the query: ${error instanceof Error ? error.message : error}`);
    } finally {
      setFinding(false);
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs the preset query once, on mount.
  useEffect(() => {
    if (missing !== undefined && editing.canEdit) void find();
  }, []);

  if (!editing.canEdit) {
    return <p className="empty">Start or resume a change set to edit many features at once.</p>;
  }
  const properties = views?.status === "ok" ? views.data : [];
  const targetView = properties.find((v) => v.name === target);
  const tooMany = selection !== undefined && selection.total > MAX_OBJECTIDS;

  const reset = () => {
    setSelection(undefined);
    setDone(undefined);
  };

  return (
    <div className="bulk-edit">
      <form
        className="inline-form"
        aria-label="Select features"
        onSubmit={(event) => {
          event.preventDefault();
          void find();
        }}
      >
        <select
          className="input"
          aria-label="Class"
          required
          value={className}
          onChange={(e) => {
            setClassName(e.target.value);
            setFilterProperty("");
            setTarget("");
            reset();
          }}
        >
          <option value="" disabled>
            Features of class…
          </option>
          {(counts?.status === "ok" ? counts.data : []).map((c) => (
            <option key={c.className} value={c.className}>
              {label(c.className)} ({c.count.toLocaleString()})
            </option>
          ))}
        </select>
        <select
          className="input"
          aria-label="Filter"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value as Filter);
            reset();
          }}
        >
          <option value="all">all of them</option>
          <option value="equals">where a property equals</option>
          <option value="missing">without a property</option>
        </select>
        {filter !== "all" && (
          <select
            className="input"
            aria-label="Filter property"
            required
            value={filterProperty}
            onChange={(e) => {
              setFilterProperty(e.target.value);
              reset();
            }}
          >
            <option value="" disabled>
              Property…
            </option>
            {properties.map((v) => (
              <option key={v.name} value={v.name}>
                {optionLabel(v.name)}
              </option>
            ))}
          </select>
        )}
        {filter === "equals" && (
          <input
            className="input"
            aria-label="Value"
            placeholder="Value, e.g. a code"
            required
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              reset();
            }}
          />
        )}
        <button type="submit" className="button" disabled={finding || className === ""}>
          {finding ? "Finding…" : "Find features"}
        </button>
        {selection !== undefined && (
          <span role="status" className={tooMany ? "bar-problem" : "muted"}>
            {tooMany
              ? `${selection.total.toLocaleString()} features match; one edit takes at most ${MAX_OBJECTIDS.toLocaleString()}. Narrow the query.`
              : `${selection.total.toLocaleString()} ${selection.total === 1 ? "feature matches" : "features match"}`}
          </span>
        )}
        {problem !== undefined && (
          <span role="alert" className="bar-problem">
            {problem}
          </span>
        )}
      </form>

      {selection !== undefined && selection.total > 0 && !tooMany && (
        <div className="bulk-target">
          <select
            className="input"
            aria-label="Property to set"
            value={target}
            onChange={(e) => {
              setTarget(e.target.value);
              setDone(undefined);
            }}
          >
            <option value="" disabled>
              Set a property on all of them…
            </option>
            {properties
              .filter((v) => v.editable !== undefined)
              .map((v) => (
                <option key={v.name} value={v.name}>
                  {optionLabel(v.name)}
                </option>
              ))}
          </select>
          {targetView !== undefined && editing.registry !== undefined && (
            <PropertyEditor
              key={targetView.name}
              property={targetView}
              registry={editing.registry}
              initial={[]}
              busy={editing.busy}
              saveLabel={`Set on ${selection.total.toLocaleString()} features`}
              onSave={async (values) => {
                if (await editing.setProperty(selection.objectids, targetView.name, values)) {
                  setDone(
                    `${label(targetView.name)} is set on ${selection.total.toLocaleString()} features in the change set. Validate it to check the values.`,
                  );
                  setTarget("");
                }
              }}
              onCancel={() => setTarget("")}
            />
          )}
          {done !== undefined && (
            <p role="status" className="muted">
              {done}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
