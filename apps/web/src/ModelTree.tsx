import type { ClassCount, FeatureSummary } from "@gromatica/core";
import { classLabel, faceOf } from "@gromatica/schema";
import { useEffect, useRef, useState } from "react";
import { useResource } from "./api.ts";
import type { StoredFinding } from "./api-types.ts";
import type { Member } from "./Completeness.tsx";
import { usePublishCommands } from "./commands.tsx";
import { ClassTile } from "./face.tsx";
import { FindingMark, useOpenFindings } from "./findings.tsx";
import { CityGmlName } from "./help.tsx";
import { Icon } from "./icons.tsx";
import { ErrorState, Skeleton } from "./states.tsx";

/** Features listed per class at a time; "Show more" adds as many again. */
const PAGE = 200;
/** Search results shown at most; more means the search should be narrowed. */
const FOUND = 50;

/**
 * Current top-level features grouped by class, or found by name or identifier; selecting one
 * opens it in the inspector. Each class is also a layer of the 3D view, shown, hidden or shown
 * alone in one click.
 */
export function ModelTree(props: {
  /** The selected feature, revealed in its class when it is a top-level one. */
  readonly selected: FeatureSummary | undefined;
  readonly onSelect: (id: number) => void;
  /** Features selected together, by objectid. */
  readonly group: ReadonlySet<string>;
  /** Add a feature to the selection, or take it out (Shift+click). */
  readonly onToggle: (feature: Member) => void;
  readonly onSelectMany: (features: readonly Member[]) => void;
  /** A new value reloads the tree, e.g. after a commit replaced feature versions. */
  readonly version: number;
  /** Classes whose layer is off. */
  readonly hidden: ReadonlySet<string>;
  readonly onHidden: (hidden: ReadonlySet<string>) => void;
}) {
  const counts = useResource<ClassCount[]>("/features/counts", props.version);
  const { hidden, onHidden } = props;
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  usePublishCommands("layers", [
    {
      name: "Find a feature by name or identifier",
      key: "/",
      run: () => searchRef.current?.focus(),
    },
    ...(hidden.size === 0 ? [] : [{ name: "Show every class", run: () => onHidden(new Set()) }]),
  ]);

  const search = (
    <input
      ref={searchRef}
      className="input tree-search"
      type="search"
      aria-label="Find a feature by name or identifier"
      aria-keyshortcuts="/"
      placeholder="Find by name or identifier"
      value={query}
      onChange={(e) => setQuery(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        setQuery("");
        e.currentTarget.blur();
      }}
    />
  );
  if (query.trim() !== "") {
    return (
      <>
        {search}
        <SearchResults
          query={query.trim()}
          selectedId={props.selected?.id}
          group={props.group}
          onSelect={props.onSelect}
          onToggle={props.onToggle}
          onSelectMany={props.onSelectMany}
        />
      </>
    );
  }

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
  // Classes by module, so the tree shows how the model is organised (CityGML 3.0 modules).
  const modules = Map.groupBy(counts.data, (c) => faceOf(c.className).module);
  return (
    <>
      {search}
      {[...modules].map(([module, entries]) => (
        <section key={module} className="tree-module" aria-label={module}>
          <h3 className="tree-module-name">{module}</h3>
          <ul className="tree">
            {entries.map((entry) => {
              const others = counts.data
                .map((c) => c.className)
                .filter((c) => c !== entry.className);
              const alone = !hidden.has(entry.className) && others.every((c) => hidden.has(c));
              return (
                <ClassNode
                  key={entry.className}
                  entry={entry}
                  selected={
                    props.selected?.className === entry.className ? props.selected : undefined
                  }
                  group={props.group}
                  onSelect={props.onSelect}
                  onToggleFeature={props.onToggle}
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
        </section>
      ))}
    </>
  );
}

function ClassNode(props: {
  readonly entry: ClassCount;
  /** The selected feature, when it is of this class. */
  readonly selected: FeatureSummary | undefined;
  readonly group: ReadonlySet<string>;
  readonly onSelect: (id: number) => void;
  readonly onToggleFeature: (feature: Member) => void;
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
  const { selected } = props;
  const name = classLabel(className);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const findings = useOpenFindings();
  const features = useResource<FeatureSummary[]>(
    open ? `/features?class=${encodeURIComponent(className)}&limit=${shown}` : null,
    props.version,
  );
  const list = useRef<HTMLDivElement>(null);
  // Reveal a feature selected elsewhere (the 3D view, a finding): open its class, scroll to it.
  useEffect(() => {
    if (selected !== undefined) setOpen(true);
  }, [selected]);
  const loaded = features?.status === "ok";
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll once the rows are there.
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [selected, loaded]);
  // A selected feature beyond the rows loaded so far is listed first, so it is never missing.
  const rows =
    features?.status !== "ok"
      ? []
      : selected === undefined || features.data.some((f) => f.id === selected.id)
        ? features.data
        : [selected, ...features.data];

  return (
    <li>
      <div className={props.hidden ? "tree-class layer-off" : "tree-class"}>
        <button
          type="button"
          className="tree-row"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <span className="disclosure" aria-hidden="true">
            <Icon name={open ? "expand" : "collapse"} size={16} />
          </span>
          <ClassTile className={className} />
          <span className="tree-label">{name}</span>
          <CityGmlName name={className} />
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
        <div className="tree-children" ref={list}>
          {features.status === "loading" && <Skeleton lines={Math.min(count, 3)} />}
          {features.status === "error" && (
            <ErrorState
              what={`${name} features`}
              message={features.message}
              retry={features.retry}
            />
          )}
          {features.status === "ok" && (
            <ul className="tree">
              {rows.map((feature) => (
                <li key={feature.id}>
                  <FeatureRow
                    feature={feature}
                    current={feature.id === selected?.id || props.group.has(feature.objectid)}
                    findings={findings.get(feature.objectid) ?? []}
                    onSelect={props.onSelect}
                    onToggle={props.onToggleFeature}
                  />
                </li>
              ))}
              {count > shown && (
                <li>
                  <button
                    type="button"
                    className="link-button tree-more"
                    onClick={() => setShown((n) => n + PAGE)}
                  >
                    Show more · {shown.toLocaleString()} of {count.toLocaleString()} listed
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

/** Features of any class whose name or identifier holds the query, as the server finds them. */
function SearchResults(props: {
  readonly query: string;
  readonly selectedId: number | undefined;
  readonly group: ReadonlySet<string>;
  readonly onSelect: (id: number) => void;
  readonly onToggle: (feature: Member) => void;
  readonly onSelectMany: (features: readonly Member[]) => void;
}) {
  const [debounced, setDebounced] = useState(props.query);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(props.query), 200);
    return () => clearTimeout(timer);
  }, [props.query]);
  const found = useResource<FeatureSummary[]>(
    `/features?search=${encodeURIComponent(debounced)}&limit=${FOUND}`,
  );
  const findings = useOpenFindings();
  if (found === undefined || found.status === "loading") return <Skeleton lines={3} />;
  if (found.status === "error") {
    return <ErrorState what="the search" message={found.message} retry={found.retry} />;
  }
  if (found.data.length === 0) {
    return <p className="empty">No feature's name or identifier contains “{debounced}”.</p>;
  }
  return (
    <ul className="tree" aria-label={`Features matching ${debounced}`}>
      {found.data.length > 1 && (
        <li>
          <button
            type="button"
            className="link-button tree-more"
            onClick={() => props.onSelectMany(found.data)}
          >
            Select all {found.data.length} found
          </button>
        </li>
      )}
      {found.data.map((feature) => (
        <li key={feature.id}>
          <FeatureRow
            feature={feature}
            current={feature.id === props.selectedId || props.group.has(feature.objectid)}
            findings={findings.get(feature.objectid) ?? []}
            onSelect={props.onSelect}
            onToggle={props.onToggle}
            showClass
          />
        </li>
      ))}
      {found.data.length === FOUND && (
        <li className="muted">The first {FOUND} matches; type more to narrow them down.</li>
      )}
    </ul>
  );
}

/** A feature in a list: its name first, its identifier beside it, its class when asked. */
function FeatureRow(props: {
  readonly feature: FeatureSummary;
  readonly current: boolean;
  readonly findings: readonly StoredFinding[];
  readonly onSelect: (id: number) => void;
  readonly onToggle: (feature: Member) => void;
  readonly showClass?: boolean;
}) {
  const { feature } = props;
  const secondary = [
    props.showClass ? classLabel(feature.className) : undefined,
    feature.name === undefined ? undefined : feature.objectid,
  ].filter((part) => part !== undefined);
  return (
    <button
      type="button"
      className="tree-row feature-row"
      aria-current={props.current}
      title="Shift+click adds it to the selection or takes it out"
      onClick={(event) => (event.shiftKey ? props.onToggle(feature) : props.onSelect(feature.id))}
    >
      {props.showClass && <ClassTile className={feature.className} size="sm" />}
      <span className="tree-label">{feature.name ?? feature.objectid}</span>
      {secondary.length > 0 && <span className="tree-secondary">{secondary.join(" · ")}</span>}
      <FindingMark findings={props.findings} />
    </button>
  );
}
