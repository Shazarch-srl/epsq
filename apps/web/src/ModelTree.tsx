import { type ClassCount, type FeatureQuery, type FeatureSummary, MAX_OBJECTIDS } from "@epsq/core";
import { classLabel, faceOf } from "@epsq/schema";
import { useEffect, useRef, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { send, useResource } from "./api.ts";
import type { StoredFinding } from "./api-types.ts";
import type { Member } from "./Completeness.tsx";
import { usePublishCommands } from "./commands.tsx";
import { FindFilters, useViewBox } from "./Find.tsx";
import { ClassTile } from "./face.tsx";
import { activeFilters, type Filters, findQuery, NO_FILTERS } from "./find-query.ts";
import { FindingMark, useOpenFindings } from "./findings.tsx";
import { CityGmlName } from "./help.tsx";
import { Icon } from "./icons.tsx";
import type { ViewStatus } from "./StatusBar.tsx";
import { ErrorState, Skeleton } from "./states.tsx";

/** Features listed per class at a time; "Show more" adds as many again. */
const PAGE = 200;
/** Found features listed at a time; "Show more" adds as many again. */
const FOUND = 50;

/**
 * Current top-level features grouped by class, or found by name, identifier, class, attribute
 * and area (roadmap R1); selecting one opens it in the inspector. Each class is also a layer
 * of the 3D view, shown, hidden or shown alone in one click.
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
  /** The area the 3D view shows, for finding only there. */
  readonly shown: ViewStatus["shown"];
}) {
  const counts = useResource<ClassCount[]>(
    "/features/counts",
    "Loading model layers",
    props.version,
  );
  const { hidden, onHidden } = props;
  const [text, setText] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [filtering, setFiltering] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const viewBox = useViewBox(filters.inView ? props.shown : undefined);
  const query = findQuery(text, filters, viewBox);
  const active = activeFilters(filters);
  usePublishCommands("layers", [
    {
      name: "Find a feature by name or identifier",
      key: "/",
      run: () => searchRef.current?.focus(),
    },
    {
      name: filtering ? "Hide the filters" : "Find features by class, attribute or area",
      run: () => setFiltering(!filtering),
    },
    ...(hidden.size === 0 ? [] : [{ name: "Show every class", run: () => onHidden(new Set()) }]),
  ]);

  const search = (
    <>
      <div className="find-bar">
        <input
          ref={searchRef}
          className="input"
          type="search"
          aria-label="Find a feature by name or identifier"
          aria-keyshortcuts="/"
          placeholder="Find by name or identifier"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            setText("");
            e.currentTarget.blur();
          }}
        />
        <button
          type="button"
          className="icon-button filter-button"
          aria-pressed={filtering}
          aria-expanded={filtering}
          aria-label={active > 0 ? `Filters, ${active} on` : "Filters"}
          title="Find by class, attribute or area"
          onClick={() => setFiltering(!filtering)}
        >
          <Icon name="filter" />
          {active > 0 && <span className="filter-count">{active}</span>}
        </button>
      </div>
      {filtering && (
        <FindFilters
          filters={filters}
          onChange={setFilters}
          classes={counts?.status === "ok" ? counts.data : []}
        />
      )}
    </>
  );
  if (query !== undefined) {
    return (
      <>
        {search}
        <FindResults
          query={query}
          version={props.version}
          selectedId={props.selected?.id}
          group={props.group}
          onSelect={props.onSelect}
          onToggle={props.onToggle}
          onSelectMany={props.onSelectMany}
        />
      </>
    );
  }
  if (filters.inView && viewBox === undefined) {
    return (
      <>
        {search}
        <p className="empty">Waiting for the 3D view to show an area…</p>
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
  // Classes by module, so the tree shows how the model is organised (CityGML 3.0 modules); an
  // ADE's classes under the ADE's name.
  const modules = Map.groupBy(counts.data, (c) => c.ade ?? faceOf(c.className).module);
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
    "Loading layer features",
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
        <div className="class-layer-actions">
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

interface Page {
  /** How many match, up to MAX_OBJECTIDS; `more` when more do. */
  readonly total: number;
  readonly more?: true;
  readonly features: readonly FeatureSummary[];
}

type Found =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string }
  | ({ readonly status: "ok" } & Page);

/** The features a query finds, a page at a time, with how many match and Select all. */
function FindResults(props: {
  readonly query: FeatureQuery;
  /** A new value finds again, e.g. after a commit. */
  readonly version: number;
  readonly selectedId: number | undefined;
  readonly group: ReadonlySet<string>;
  readonly onSelect: (id: number) => void;
  readonly onToggle: (feature: Member) => void;
  readonly onSelectMany: (features: readonly Member[]) => void;
}) {
  // Typing and choosing filters change the query often: ask once it rests.
  const key = JSON.stringify(props.query);
  const [debounced, setDebounced] = useState(key);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(key), 250);
    return () => clearTimeout(timer);
  }, [key]);
  const [found, setFound] = useState<Found>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  usePendingActivity("Searching for features", found.status === "loading" || busy);
  const [problem, setProblem] = useState<string>();
  const findings = useOpenFindings();

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` and `attempt` find again.
  useEffect(() => {
    let current = true;
    setFound({ status: "loading" });
    setProblem(undefined);
    void send<Page>("POST", "/features/find", { ...JSON.parse(debounced), limit: FOUND }).then(
      (sent) => {
        if (!current) return;
        setFound(sent.ok ? { status: "ok", ...sent.data } : { status: "error", ...sent });
      },
    );
    return () => {
      current = false;
    };
  }, [debounced, props.version, attempt]);

  if (found.status === "loading") return <Skeleton lines={3} />;
  if (found.status === "error") {
    return (
      <ErrorState
        what="the search"
        message={found.message}
        retry={() => setAttempt((n) => n + 1)}
      />
    );
  }
  if (found.total === 0) {
    return (
      <p className="empty">
        No matches.{" "}
        {props.query.text === undefined
          ? "Adjust the filters."
          : "Try a shorter name, a full ID or fewer filters."}
      </p>
    );
  }

  const query = JSON.parse(debounced) as FeatureQuery;
  const showMore = async () => {
    setBusy(true);
    const sent = await send<Page>("POST", "/features/find", {
      ...query,
      limit: FOUND,
      offset: found.features.length,
    });
    setBusy(false);
    if (!sent.ok) setProblem(sent.message);
    else setFound({ ...found, features: [...found.features, ...sent.data.features] });
  };
  const selectAll = async () => {
    if (found.features.length >= found.total) return props.onSelectMany(found.features);
    setBusy(true);
    const sent = await send<Page>("POST", "/features/find", { ...query, all: true });
    setBusy(false);
    if (!sent.ok) setProblem(sent.message);
    else props.onSelectMany(sent.data.features);
  };
  const left = found.total - found.features.length;
  return (
    <>
      <div className="find-summary" role="status">
        <span>
          {found.more && "More than "}
          <strong>{found.total.toLocaleString()}</strong> found
        </span>
        {found.total > 1 && (
          <button
            type="button"
            className="link-button"
            disabled={busy}
            title={
              found.more
                ? `Selects the first ${MAX_OBJECTIDS.toLocaleString()}, as many as one change may edit`
                : "Select them all, to edit them together in the inspector"
            }
            onClick={() => void selectAll()}
          >
            Select all
          </button>
        )}
      </div>
      {problem !== undefined && (
        <p className="bar-problem" role="alert">
          {problem}
        </p>
      )}
      <ul className="tree" aria-label="Features found">
        {found.features.map((feature) => (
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
        {left > 0 && (
          <li>
            <button
              type="button"
              className="link-button tree-more"
              disabled={busy}
              onClick={() => void showMore()}
            >
              Show {Math.min(left, FOUND).toLocaleString()} more
              {!found.more && ` of ${left.toLocaleString()}`}
            </button>
          </li>
        )}
      </ul>
    </>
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
