import type { ClassCount, FeatureSummary } from "@gromatica/core";
import { label } from "@gromatica/schema";
import { useState } from "react";
import { useResource } from "./api.ts";
import { FindingMark, useOpenFindings } from "./findings.tsx";
import { ErrorState, Skeleton } from "./states.tsx";

const PAGE = 50;

/** Current top-level features grouped by class; selecting one opens it in the inspector. */
export function ModelTree(props: {
  readonly selectedId: number | undefined;
  readonly onSelect: (id: number) => void;
  /** A new value reloads the tree, e.g. after a commit replaced feature versions. */
  readonly version: number;
}) {
  const counts = useResource<ClassCount[]>("/features/counts", props.version);

  if (counts === undefined || counts.status === "loading") return <Skeleton lines={4} />;
  if (counts.status === "error") {
    return <ErrorState what="the model" message={counts.message} retry={counts.retry} />;
  }
  if (counts.data.length === 0) {
    return (
      <p className="empty">
        The database has no features yet. Import a CityGML file with citydb-tool (see
        docs/architecture/deployment.md).
      </p>
    );
  }
  return (
    <ul className="tree">
      {counts.data.map((entry) => (
        <ClassNode key={entry.className} entry={entry} {...props} />
      ))}
    </ul>
  );
}

function ClassNode(props: {
  readonly entry: ClassCount;
  readonly selectedId: number | undefined;
  readonly onSelect: (id: number) => void;
  readonly version: number;
}) {
  const { className, count } = props.entry;
  const [open, setOpen] = useState(false);
  const findings = useOpenFindings();
  const features = useResource<FeatureSummary[]>(
    open ? `/features?class=${encodeURIComponent(className)}&limit=${PAGE}` : null,
    props.version,
  );

  return (
    <li>
      <button
        type="button"
        className="tree-row"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        title={className}
      >
        <span className="disclosure" aria-hidden="true">
          {open ? "▾" : "▸"}
        </span>
        <span>{label(className)}</span>
        <span className="count">{count}</span>
      </button>
      {open && features !== undefined && (
        <div className="tree-children">
          {features.status === "loading" && <Skeleton lines={Math.min(count, 3)} />}
          {features.status === "error" && (
            <ErrorState
              what={`${label(className)} features`}
              message={features.message}
              retry={features.retry}
            />
          )}
          {features.status === "ok" && (
            <ul className="tree">
              {features.data.map((feature) => (
                <li key={feature.id}>
                  <button
                    type="button"
                    className="tree-row"
                    aria-current={feature.id === props.selectedId}
                    onClick={() => props.onSelect(feature.id)}
                  >
                    {feature.name ?? feature.objectid}
                    <FindingMark findings={findings.get(feature.objectid) ?? []} />
                  </button>
                </li>
              ))}
              {count > PAGE && (
                <li className="muted">
                  Showing {PAGE} of {count}.
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}
