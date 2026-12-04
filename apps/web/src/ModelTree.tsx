import type { ClassCount, FeatureSummary } from "@gromatica/core";
import { label } from "@gromatica/schema";
import { useState } from "react";
import { useResource } from "./api.ts";
import { usePublishCommands } from "./commands.tsx";
import { FindingMark, useOpenFindings } from "./findings.tsx";
import { Icon } from "./icons.tsx";
import { ErrorState, Skeleton } from "./states.tsx";

const PAGE = 50;

/**
 * Current top-level features grouped by class; selecting one opens it in the inspector. Each
 * class is also a layer of the 3D view, shown, hidden or shown alone in one click.
 */
export function ModelTree(props: {
  readonly selectedId: number | undefined;
  readonly onSelect: (id: number) => void;
  /** A new value reloads the tree, e.g. after a commit replaced feature versions. */
  readonly version: number;
  /** Classes whose layer is off. */
  readonly hidden: ReadonlySet<string>;
  readonly onHidden: (hidden: ReadonlySet<string>) => void;
}) {
  const counts = useResource<ClassCount[]>("/features/counts", props.version);
  const { hidden, onHidden } = props;
  usePublishCommands(
    "layers",
    hidden.size === 0 ? [] : [{ name: "Show every class", run: () => onHidden(new Set()) }],
  );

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
      {counts.data.map((entry) => {
        const others = counts.data.map((c) => c.className).filter((c) => c !== entry.className);
        const alone = !hidden.has(entry.className) && others.every((c) => hidden.has(c));
        return (
          <ClassNode
            key={entry.className}
            entry={entry}
            selectedId={props.selectedId}
            onSelect={props.onSelect}
            version={props.version}
            hidden={hidden.has(entry.className)}
            alone={alone && others.length > 0}
            canIsolate={others.length > 0}
            onToggle={() => {
              const next = new Set(hidden);
              if (!next.delete(entry.className)) next.add(entry.className);
              onHidden(next);
            }}
            onIsolate={() => onHidden(new Set(alone ? [] : others))}
          />
        );
      })}
    </ul>
  );
}

function ClassNode(props: {
  readonly entry: ClassCount;
  readonly selectedId: number | undefined;
  readonly onSelect: (id: number) => void;
  readonly version: number;
  readonly hidden: boolean;
  /** The only class shown. */
  readonly alone: boolean;
  /** There are other classes to hide. */
  readonly canIsolate: boolean;
  readonly onToggle: () => void;
  readonly onIsolate: () => void;
}) {
  const { className, count } = props.entry;
  const name = label(className);
  const [open, setOpen] = useState(false);
  const findings = useOpenFindings();
  const features = useResource<FeatureSummary[]>(
    open ? `/features?class=${encodeURIComponent(className)}&limit=${PAGE}` : null,
    props.version,
  );

  return (
    <li>
      <div className={props.hidden ? "tree-class layer-off" : "tree-class"}>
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
          <span className="tree-label">{name}</span>
          <span className="count">{count.toLocaleString()}</span>
        </button>
        <button
          type="button"
          className="layer-button"
          aria-pressed={!props.hidden}
          aria-label={`Show ${name} in the 3D view`}
          title={props.hidden ? `Show ${name} in the 3D view` : `Hide ${name} in the 3D view`}
          onClick={props.onToggle}
        >
          <Icon name={props.hidden ? "hidden" : "eye"} />
        </button>
        {props.canIsolate && (
          <button
            type="button"
            className="layer-button"
            aria-pressed={props.alone}
            aria-label={`Show only ${name}`}
            title={props.alone ? "Show every class again" : `Show only ${name} in the 3D view`}
            onClick={props.onIsolate}
          >
            <Icon name="isolate" />
          </button>
        )}
      </div>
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
