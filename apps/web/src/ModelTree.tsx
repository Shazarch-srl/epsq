import type { ClassCount, FeatureSummary } from "@epsq/core";
import { classLabel, faceOf } from "@epsq/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { useResource } from "./api.ts";
import type { Member } from "./Completeness.tsx";
import {
  ContextMenu,
  featureHeading,
  groupHeading,
  type MenuHeading,
  type MenuOpening,
  SelectionMenu,
} from "./ContextMenu.tsx";
import { type Command, usePublishCommands } from "./commands.tsx";
import { FeatureRow, menuHandlers, type OpenFeatureMenu } from "./FeatureRow.tsx";
import { FindFilters, useViewBox } from "./Find.tsx";
import { FindResults } from "./FindResults.tsx";
import { ClassTile } from "./face.tsx";
import { activeFilters, type Filters, findQuery, NO_FILTERS } from "./find-query.ts";
import { useOpenFindings } from "./findings.tsx";
import { CityGmlName } from "./help.tsx";
import { Icon } from "./icons.tsx";
import type { ViewStatus } from "./StatusBar.tsx";
import { ErrorState, Skeleton } from "./states.tsx";

/** Features listed per class at a time; "Show more" adds as many again. */
const PAGE = 200;

/** A context menu open in the panel: a class's own, or the selection's. */
type PanelMenu = {
  readonly heading: MenuHeading;
  readonly opening: MenuOpening;
  /** A class's actions; undefined for the selection's menu. */
  readonly groups?: readonly (readonly Command[])[];
};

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
  const [menu, setMenu] = useState<PanelMenu>();
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const classes = counts?.status === "ok" ? counts.data.map((c) => c.className) : [];
  const toggleClass = (className: string) => {
    const next = new Set(hidden);
    if (!next.delete(className)) next.add(className);
    onHidden(next);
  };
  /** Shows only the class, or every class again when it is already alone. */
  const isolateClass = (className: string) => {
    const others = classes.filter((c) => c !== className);
    onHidden(new Set(alone(className, classes, hidden) ? [] : others));
  };
  const findIn = (className: string) => {
    setFilters({ ...filters, className });
    setFiltering(true);
  };
  const openFeatureMenu: OpenFeatureMenu = (feature, opening) => {
    const grouped = props.group.has(feature.objectid);
    if (!grouped && feature.id !== props.selected?.id) props.onSelect(feature.id);
    setMenu({
      heading: grouped ? groupHeading(props.group.size) : featureHeading(feature),
      opening,
    });
  };
  // The selected feature's class, when it is a layer: shown, hidden or alone from its menu too.
  const layer = classes.find((c) => c === props.selected?.className && props.group.size === 0);
  usePublishCommands("layers", [
    ...(layer === undefined
      ? []
      : layerCommands(layer, classes, hidden, toggleClass, isolateClass)),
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
      {menu !== undefined &&
        (menu.groups === undefined ? (
          <SelectionMenu heading={menu.heading} opening={menu.opening} onClose={closeMenu} />
        ) : (
          <ContextMenu
            heading={menu.heading}
            groups={menu.groups}
            opening={menu.opening}
            onClose={closeMenu}
          />
        ))}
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
          onMenu={openFeatureMenu}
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
        The model has no features yet. Draw one, or drop a CityGML 3.0 file on the 3D view. Larger
        models and earlier versions of CityGML are loaded with citydb-tool.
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
              const name = classLabel(entry.className);
              const commands = layerCommands(
                entry.className,
                classes,
                hidden,
                toggleClass,
                isolateClass,
              );
              const showAll = { name: "Show every class", run: () => onHidden(new Set()) };
              const find = {
                name: "Find in this class",
                icon: "filter",
                run: () => findIn(entry.className),
              } satisfies Command;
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
                  alone={classes.length > 1 && alone(entry.className, classes, hidden)}
                  canIsolate={classes.length > 1}
                  onToggle={() => toggleClass(entry.className)}
                  onIsolate={() => isolateClass(entry.className)}
                  onMenu={(opening) =>
                    setMenu({
                      heading: {
                        className: entry.className,
                        title: name,
                        detail: `${entry.count.toLocaleString()} in the model`,
                      },
                      opening,
                      groups: [[...commands, ...(hidden.size > 0 ? [showAll] : [])], [find]],
                    })
                  }
                  onFeatureMenu={openFeatureMenu}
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
  /** Opens the class's own menu. */
  readonly onMenu: (opening: MenuOpening) => void;
  readonly onFeatureMenu: OpenFeatureMenu;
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
          aria-keyshortcuts="Shift+F10"
          onClick={() => setOpen(!open)}
          {...menuHandlers(props.onMenu)}
        >
          <span className="disclosure" aria-hidden="true">
            <Icon name={open ? "expand" : "collapse"} size={16} />
          </span>
          <ClassTile className={className} />
          <span className="tree-label">{name}</span>
          <CityGmlName name={className} />
          <span className="count">{count.toLocaleString()}</span>
        </button>
        <div className="layer-actions">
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
                    onMenu={props.onFeatureMenu}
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

/** Whether the class is the only one shown. */
function alone(className: string, classes: readonly string[], hidden: ReadonlySet<string>) {
  return !hidden.has(className) && classes.every((c) => c === className || hidden.has(c));
}

/** Show or hide a class in the 3D view, and show it alone or every class again. */
function layerCommands(
  className: string,
  classes: readonly string[],
  hidden: ReadonlySet<string>,
  toggle: (className: string) => void,
  isolate: (className: string) => void,
): Command[] {
  const name = classLabel(className);
  const off = hidden.has(className);
  return [
    {
      name: off ? `Show ${name} in the 3D view` : `Hide ${name} in the 3D view`,
      icon: off ? "eye" : "hidden",
      menu: { place: "view", label: off ? `Show ${name}` : `Hide ${name}` },
      run: () => toggle(className),
    },
    ...(classes.length > 1
      ? [
          {
            name: alone(className, classes, hidden)
              ? "Show every class again"
              : `Show only ${name} in the 3D view`,
            icon: "isolate",
            menu: {
              place: "view",
              label: alone(className, classes, hidden) ? "Show every class" : `Show only ${name}`,
            },
            run: () => isolate(className),
          } satisfies Command,
        ]
      : []),
  ];
}
