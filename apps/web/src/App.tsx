import {
  buildingPartCreations,
  collectBuildingParts,
  collectCreations,
  type FeatureDetail,
  type FeatureVersionRecord,
  type NewFeature,
} from "@epsq/core";
import { BUILDING_PART_CLASS } from "@epsq/geometry";
import { classLabel } from "@epsq/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityProvider, useTrackActivity } from "./activity.tsx";
import { get, type Resource, useResource } from "./api.ts";
import type { DefectLines, MapLayer, TerrainLayer } from "./api-types.ts";
import { ChangeSetBar, StartChangeSet } from "./ChangeSetBar.tsx";
import { ChangeSetPanel } from "./ChangeSetPanel.tsx";
import { Completeness, type Member } from "./Completeness.tsx";
import { CommandsProvider } from "./commands.tsx";
import { EditingProvider, useEditing } from "./editing.tsx";
import { GroupPanel, useGrouper } from "./group.tsx";
import { HelpProvider, PanelHelp, Term } from "./help.tsx";
import { useImportPicker } from "./ImportPackage.tsx";
import { Inspector } from "./Inspector.tsx";
import { Section } from "./inspector-parts.tsx";
import { FoldButton, Splitter, useLayout } from "./layout.tsx";
import { ManyInspector } from "./ManyInspector.tsx";
import { MapLayerList, ServicePanel } from "./MapLayers.tsx";
import { ModelTree } from "./ModelTree.tsx";
import { MergePanel, useMerger } from "./merge.tsx";
import { NewFeatureInspector } from "./NewFeatureInspector.tsx";
import { NewFeaturePanel } from "./NewFeaturePanel.tsx";
import { useBuilder } from "./new-feature.tsx";
import { OpeningsPanel, useOpener } from "./openings.tsx";
import { useReferenceLayerPreference } from "./reference-layer-preferences.ts";
import { ReferenceViewProvider } from "./reference-view.tsx";
import { RoofCorrectionPanel, useRoofCorrector } from "./roof-correction.tsx";
import { StatusBar, type ViewStatus } from "./StatusBar.tsx";
import { SplitPanel, useSplitter } from "./split.tsx";
import { ErrorState, Skeleton } from "./states.tsx";
import { SurfaceClassPanel, useSurfaceClasser } from "./surface-classes.tsx";
import { TerrainLayers } from "./Terrain.tsx";
import { Textures } from "./Textures.tsx";
import { TOOL_FIELDS_ID } from "./viewport/ToolGuide.tsx";
import { ViewportPanel } from "./viewport/ViewportPanel.tsx";

/** No defect shown in the 3D view. */
const NO_DEFECT: DefectLines = [];
const NO_TERRAINS: readonly TerrainLayer[] = [];
const NO_MAP_LAYERS: readonly MapLayer[] = [];
const REFERENCE_PREFERENCE_NOT_SAVED = "Your browser could not save this view for your next visit.";

/** Application frame. Regions follow docs/ux/guidelines.md. */
export function App() {
  return (
    <ActivityProvider>
      <CommandsProvider>
        <HelpProvider>
          <EditingProvider>
            <ReferenceViewProvider>
              <Editor />
            </ReferenceViewProvider>
          </EditingProvider>
        </HelpProvider>
      </CommandsProvider>
    </ActivityProvider>
  );
}

function Editor() {
  const track = useTrackActivity();
  const editing = useEditing();
  const { dataVersion } = editing;
  // One selection: a feature of the model by row id, one created in the change set, or a
  // group of two or more features of the model.
  const [selectedId, setSelectedId] = useState<number>();
  const [selectedNew, setSelectedNew] = useState<string>();
  const [group, setGroup] = useState<readonly Member[]>([]);
  /** Why the feature asked for by its identifier is not selected; any selection clears it. */
  const [unfound, setUnfound] = useState<Resource<never>>();
  const select = useCallback((id: number | undefined) => {
    setSelectedId(id);
    setSelectedNew(undefined);
    setGroup([]);
    setUnfound(undefined);
  }, []);
  const selectNew = useCallback((objectid: string) => {
    setSelectedNew(objectid);
    setSelectedId(undefined);
    setGroup([]);
    setUnfound(undefined);
  }, []);
  const [leftTab, setLeftTab] = useState<"model" | "change-set">("model");
  /** Bumped to point the 3D view at the selection. */
  const [frameRequest, setFrameRequest] = useState(0);
  /** Where a defect found by checking a stored shape is, shown in the 3D view (R5). */
  const [defect, setDefect] = useState<DefectLines>(NO_DEFECT);
  const requestFrame = useCallback(() => setFrameRequest((n) => n + 1), []);
  const builder = useBuilder(selectNew, select, selectedId);
  const corrector = useRoofCorrector();
  const classer = useSurfaceClasser();
  const splitter = useSplitter();
  const merger = useMerger();
  const opener = useOpener();
  const grouper = useGrouper(selectNew);
  const [draft, setDraft] = useState<{ readonly feature: NewFeature }>();
  /** Select a feature created in the change set and point the 3D view at it. */
  const showNew = useCallback(
    (feature: NewFeature) => {
      selectNew(feature.objectid);
      setDraft({ feature });
    },
    [selectNew],
  );
  /** Terrain reference layers (ADR-0021), those turned off, and where one being added goes. */
  const [terrainVersion, setTerrainVersion] = useState(0);
  const terrains = useResource<TerrainLayer[]>("/terrains", "Loading terrain", terrainVersion);
  const [hiddenTerrains, setHiddenTerrains, terrainVisibilitySaved] =
    useReferenceLayerPreference("hidden-terrain");
  const [seeThroughTerrains, setSeeThroughTerrains, terrainTransparencySaved] =
    useReferenceLayerPreference("see-through-terrain");
  const [placement, setPlacement] = useState<DefectLines>(NO_DEFECT);
  /** Map layers (ADR-0022), those turned off, and whether a service is being added. */
  const [mapLayerVersion, setMapLayerVersion] = useState(0);
  const mapLayers = useResource<MapLayer[]>("/map-layers", "Loading map layers", mapLayerVersion);
  const [hiddenMapLayers, setHiddenMapLayers, mapVisibilitySaved] =
    useReferenceLayerPreference("hidden-map");
  const [addingService, setAddingService] = useState(false);
  const referenceImport = useMemo(
    () => ({
      onPlacement: setPlacement,
      onAdded: () => setTerrainVersion((n) => n + 1),
      onLayerAdded: () => setMapLayerVersion((n) => n + 1),
    }),
    [],
  );
  const importer = useImportPicker(showNew, referenceImport);
  const { open: openChangeSet, canEdit } = editing;
  const created = useMemo(
    () =>
      openChangeSet === undefined || !canEdit
        ? new Map<string, NewFeature>()
        : collectCreations(openChangeSet.changeSet.operations),
    [openChangeSet, canEdit],
  );
  const draftParts = useMemo(
    () =>
      !canEdit
        ? new Map<string, NewFeature>()
        : new Map(
            [
              ...[...created.values()].flatMap((f) =>
                f.children
                  .filter((c) => c.feature.className === BUILDING_PART_CLASS)
                  .map((c) => c.feature),
              ),
              ...[
                ...collectBuildingParts(openChangeSet?.changeSet.operations ?? []).values(),
              ].flatMap((extension) => {
                const newIds = new Set(buildingPartCreations(extension).map((p) => p.objectid));
                return extension.feature.children.flatMap(({ feature }) =>
                  newIds.has(feature.objectid) ? [feature] : [],
                );
              }),
            ].map((part) => [part.objectid, part]),
          ),
    [canEdit, created, openChangeSet],
  );
  // Removed, or committed and so in the model: then it is selected no more.
  const newFeature =
    selectedNew === undefined
      ? undefined
      : (created.get(selectedNew) ?? draftParts.get(selectedNew));
  const [hiddenClasses, setHiddenClasses] = useState<ReadonlySet<string>>(new Set());
  const [viewStatus, setViewStatus] = useState<ViewStatus>({});
  /** An action waiting for a change set to be started in the inspector column. */
  const [needing, setNeeding] = useState<{ readonly purpose: string; readonly then: () => void }>();
  const onNeedChangeSet = useCallback(
    (purpose: string, then: () => void) => setNeeding({ purpose, then }),
    [],
  );
  const onViewStatus = useCallback(
    (patch: Partial<ViewStatus>) => setViewStatus((current) => ({ ...current, ...patch })),
    [],
  );
  const layout = useLayout();
  const { sizes } = layout;
  // A tool or an import works in the inspector column: unfold it when one starts.
  /** The panel of the tool under way, in the order the guide over the 3D view follows. */
  const toolPanel =
    builder.stage !== "idle" ? (
      <NewFeaturePanel builder={builder} onSelect={(id) => void selectCurrent(id)} />
    ) : corrector.target !== undefined ? (
      <RoofCorrectionPanel corrector={corrector} />
    ) : classer.target !== undefined ? (
      <SurfaceClassPanel classer={classer} />
    ) : splitter.target !== undefined ? (
      <SplitPanel splitter={splitter} />
    ) : merger.targets.length > 0 ? (
      <MergePanel merger={merger} />
    ) : opener.target !== undefined ? (
      <OpeningsPanel opener={opener} />
    ) : grouper.members.length > 0 ? (
      <GroupPanel grouper={grouper} />
    ) : undefined;
  const inspectorNeeded =
    toolPanel !== undefined ||
    importer.panel !== undefined ||
    addingService ||
    needing !== undefined;
  const unfold = layout.toggle;
  useEffect(() => {
    if (inspectorNeeded && !sizes.rightOpen) unfold("right");
  }, [inspectorNeeded, sizes.rightOpen, unfold]);
  const feature = useResource<FeatureDetail>(
    selectedId === undefined ? null : `/features/${selectedId}`,
    "Loading feature details",
    dataVersion,
  );
  const objectid = feature?.status === "ok" ? feature.data.objectid : undefined;
  const groupIds = useMemo(() => new Set(group.map((m) => m.objectid)), [group]);

  /** Select the current version of a feature: commits give features new row ids. */
  const selectCurrent = useCallback(
    (target: string, frame = false): Promise<void> =>
      track("Finding the current version", async () => {
        const read = await get<FeatureVersionRecord[]>(
          `/history?objectid=${encodeURIComponent(target)}`,
        );
        const current = read.ok
          ? read.data.find((v) => v.terminationDate === undefined)
          : undefined;
        if (current === undefined) {
          select(undefined);
          setUnfound({
            status: "error",
            message: read.ok
              ? `“${target}” has no current version: it was retired, or it is not in this model.`
              : read.message,
            retry: () => void selectCurrent(target, frame),
          });
          return;
        }
        select(current.id);
        if (frame) requestFrame();
      }),
    [requestFrame, select, track],
  );

  /** Select these features; one alone is selected as itself, none clears the selection. */
  const selectMany = useCallback(
    (members: readonly Member[], frame = false) => {
      const unique = [...new Map(members.map((m) => [m.objectid, m])).values()];
      const [only] = unique;
      if (unique.length > 1) {
        setGroup(unique);
        setSelectedId(undefined);
        setSelectedNew(undefined);
        setUnfound(undefined);
      } else if (only?.id !== undefined) select(only.id);
      else if (only !== undefined) {
        void selectCurrent(only.objectid, frame);
        return;
      } else select(undefined);
      if (frame && unique.length > 0) requestFrame();
    },
    [requestFrame, select, selectCurrent],
  );
  const selectAndFrame = (members: readonly Member[]) => selectMany(members, true);
  /** What is selected now, as members, so Shift can add to it. */
  const current = (): Member[] =>
    group.length > 0
      ? [...group]
      : feature?.status === "ok" && feature.data.id === selectedId
        ? [
            {
              id: feature.data.id,
              objectid: feature.data.objectid,
              className: feature.data.className,
            },
          ]
        : [];
  const toggle = (member: Member) => {
    const now = current();
    selectMany(
      now.some((m) => m.objectid === member.objectid)
        ? now.filter((m) => m.objectid !== member.objectid)
        : [...now, member],
    );
  };
  const selectFeatures = (members: readonly Member[], add: boolean) =>
    selectMany(add ? [...current(), ...members] : members);
  const review = () => {
    setLeftTab("change-set");
    if (!sizes.leftOpen) layout.toggle("left");
    requestAnimationFrame(() =>
      document.getElementById("change-set-review")?.scrollIntoView({ block: "nearest" }),
    );
  };

  // The address names the selected feature, so a selection can be shared or bookmarked.
  useEffect(() => {
    const follow = () => {
      const linked = new URLSearchParams(window.location.hash.slice(1)).get("feature");
      if (linked) void selectCurrent(linked);
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [selectCurrent]);
  const title = feature?.status === "ok" ? (feature.data.name ?? feature.data.objectid) : undefined;
  useEffect(() => {
    if (objectid === undefined) return;
    window.history.replaceState(null, "", `#feature=${encodeURIComponent(objectid)}`);
  }, [objectid]);
  // A cleared selection leaves the address too, so a reload does not select it again.
  const hadSelection = useRef(false);
  useEffect(() => {
    if (selectedId !== undefined) hadSelection.current = true;
    else if (hadSelection.current) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, [selectedId]);
  useEffect(() => {
    document.title = title === undefined ? "EPSq · CityGML editor" : `${title} · EPSq`;
  }, [title]);

  const onCommitted = () => {
    // A new feature selected is in the model now: select what was committed.
    const committed = objectid ?? selectedNew;
    if (committed !== undefined) void selectCurrent(committed);
  };
  const selectedName =
    group.length > 0
      ? `${group.length.toLocaleString()} features`
      : newFeature !== undefined
        ? `New ${classLabel(newFeature.className).toLowerCase()}`
        : feature?.status === "ok"
          ? (feature.data.name ?? feature.data.objectid)
          : undefined;

  return (
    <div className="frame" style={layout.style}>
      <ChangeSetBar onReview={review} />

      <nav
        className={sizes.leftOpen ? "panel model-tree" : "panel model-tree folded"}
        aria-label="Model and change set"
      >
        <div className="panel-heading">
          {sizes.leftOpen && (
            <div className="tabs panel-tabs" role="tablist" aria-label="Left panel">
              {(
                [
                  ["model", "Model"],
                  ["change-set", "Change set"],
                ] as const
              ).map(([id, name]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  className="tab"
                  id={`tab-${id}`}
                  aria-selected={leftTab === id}
                  aria-controls={`tabpanel-${id}`}
                  onClick={() => setLeftTab(id)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {sizes.leftOpen && (
            <PanelHelp
              topic={leftTab === "model" ? "model" : "changes"}
              name={leftTab === "model" ? "the Model panel" : "the change set"}
            />
          )}
          <FoldButton
            panel="left"
            name="the model panel"
            open={sizes.leftOpen}
            onToggle={() => layout.toggle("left")}
          />
        </div>
        {sizes.leftOpen && (
          <div role="tabpanel" id={`tabpanel-${leftTab}`} aria-labelledby={`tab-${leftTab}`}>
            {leftTab === "model" ? (
              <>
                <ModelTree
                  selected={feature?.status === "ok" ? feature.data : undefined}
                  group={groupIds}
                  onSelect={select}
                  onToggle={toggle}
                  onSelectMany={selectMany}
                  version={dataVersion}
                  hidden={hiddenClasses}
                  onHidden={setHiddenClasses}
                  shown={viewStatus.shown}
                />
                <Section
                  id="terrain"
                  icon="relief"
                  title="Terrain"
                  count={terrains?.status === "ok" ? terrains.data.length : undefined}
                  explain={
                    <>
                      Terrain models added from files, shown under the model. They are a reference:
                      the model does not change. <Term topic="terrain">More</Term>
                    </>
                  }
                >
                  {(!terrainVisibilitySaved || !terrainTransparencySaved) && (
                    <p className="import-problem" role="status">
                      {REFERENCE_PREFERENCE_NOT_SAVED}
                    </p>
                  )}
                  {terrains?.status === "error" ? (
                    <ErrorState what="terrain" message={terrains.message} retry={terrains.retry} />
                  ) : terrains?.status === "ok" ? (
                    <TerrainLayers
                      onImport={importer.pick}
                      layers={terrains.data}
                      hidden={hiddenTerrains}
                      onHidden={setHiddenTerrains}
                      seeThrough={seeThroughTerrains}
                      onSeeThrough={setSeeThroughTerrains}
                      onRetired={() => setTerrainVersion((n) => n + 1)}
                    />
                  ) : (
                    <Skeleton lines={2} />
                  )}
                </Section>
                <Section
                  id="map-layers"
                  icon="map-layers"
                  title="Map layers"
                  count={mapLayers?.status === "ok" ? mapLayers.data.length : undefined}
                  explain={
                    <>
                      Imagery from map services and vector data from files, over the model. They are
                      a reference: the model does not change. <Term topic="map-layer">More</Term>
                    </>
                  }
                  aside={
                    <button
                      type="button"
                      className="button small"
                      disabled={editing.readOnly !== undefined}
                      title={editing.readOnly ?? "Add imagery from a WMS, WMTS or XYZ service"}
                      onClick={() => setAddingService(true)}
                    >
                      Add a map service…
                    </button>
                  }
                >
                  {!mapVisibilitySaved && (
                    <p className="import-problem" role="status">
                      {REFERENCE_PREFERENCE_NOT_SAVED}
                    </p>
                  )}
                  {mapLayers?.status === "error" ? (
                    <ErrorState
                      what="map layers"
                      message={mapLayers.message}
                      retry={mapLayers.retry}
                    />
                  ) : mapLayers?.status === "ok" ? (
                    <MapLayerList
                      layers={mapLayers.data}
                      hidden={hiddenMapLayers}
                      onHidden={setHiddenMapLayers}
                      onChanged={() => setMapLayerVersion((n) => n + 1)}
                    />
                  ) : (
                    <Skeleton lines={2} />
                  )}
                </Section>
                <Textures version={dataVersion} />
                <Section
                  id="missing"
                  icon="missing"
                  title="Missing or wrong"
                  explain="What the project's profile requires and features lack, and codes that are not in the list the profile binds to their property. A count selects those features and frames them in the 3D view."
                >
                  <Completeness onSelect={selectAndFrame} />
                </Section>
              </>
            ) : (
              <ChangeSetPanel
                onSelectObject={(id) => void selectCurrent(id)}
                onSelectNew={(id) => {
                  const made = created.get(id) ?? draftParts.get(id);
                  if (made !== undefined) showNew(made);
                }}
                onCommitted={onCommitted}
              />
            )}
          </div>
        )}
      </nav>

      <main className="viewport" aria-label="Viewport">
        {sizes.leftOpen && (
          <Splitter
            side="left"
            name="the model panel"
            width={sizes.left}
            onResize={(width) => layout.resize("left", width)}
          />
        )}
        <ViewportPanel
          selectedId={selectedId}
          feature={feature?.status === "ok" ? feature.data : undefined}
          onSelect={select}
          selectedNew={newFeature?.objectid}
          onSelectNew={(id) => {
            if (created.has(id) || draftParts.has(id)) selectNew(id);
            else void selectCurrent(id);
          }}
          group={groupIds}
          onToggle={toggle}
          onSelectMany={selectFeatures}
          frameRequest={frameRequest}
          defect={defect}
          dataVersion={dataVersion}
          builder={builder}
          corrector={corrector}
          classer={classer}
          splitter={splitter}
          merger={merger}
          opener={opener}
          grouper={grouper}
          members={group}
          draft={draft}
          onImport={importer.pick}
          onDropFile={importer.open}
          terrains={terrains?.status === "ok" ? terrains.data : NO_TERRAINS}
          hiddenTerrains={hiddenTerrains}
          seeThroughTerrains={seeThroughTerrains}
          mapLayers={mapLayers?.status === "ok" ? mapLayers.data : NO_MAP_LAYERS}
          hiddenMapLayers={hiddenMapLayers}
          placement={placement}
          hiddenClasses={hiddenClasses}
          onStatus={onViewStatus}
          onNeedChangeSet={onNeedChangeSet}
        />
        {sizes.rightOpen && (
          <Splitter
            side="right"
            name="the inspector"
            width={sizes.right}
            onResize={(width) => layout.resize("right", width)}
          />
        )}
      </main>

      <aside
        className={sizes.rightOpen ? "panel inspector" : "panel inspector folded"}
        aria-label="Inspector"
      >
        <div className="panel-heading">
          {sizes.rightOpen && <h2 className="panel-title">Inspector</h2>}
          {sizes.rightOpen && <PanelHelp topic="inspector" name="the Inspector" />}
          <FoldButton
            panel="right"
            name="the inspector"
            open={sizes.rightOpen}
            onToggle={() => layout.toggle("right")}
          />
        </div>
        {importer.input}
        {needing !== undefined && editing.open === undefined && (
          <StartChangeSet
            purpose={needing.purpose}
            onStarted={() => {
              setNeeding(undefined);
              needing.then();
            }}
            onCancel={() => setNeeding(undefined)}
          />
        )}
        {sizes.rightOpen &&
          (importer.panel ??
            (addingService ? (
              <ServicePanel
                onClose={() => setAddingService(false)}
                onAdded={() => setMapLayerVersion((n) => n + 1)}
              />
            ) : toolPanel !== undefined ? (
              // The guide over the 3D view points here when the tool's next step is a field.
              <div id={TOOL_FIELDS_ID} className="tool-fields" tabIndex={-1}>
                {toolPanel}
              </div>
            ) : group.length > 0 ? (
              <ManyInspector
                members={group}
                onSelect={selectMany}
                onSelectMissing={selectAndFrame}
                onShow={requestFrame}
                onClear={() => select(undefined)}
                onNeedChangeSet={onNeedChangeSet}
              />
            ) : newFeature !== undefined ? (
              <NewFeatureInspector
                key={newFeature.objectid}
                contained={draftParts.has(newFeature.objectid)}
                feature={newFeature}
                onShow={() => setDraft({ feature: newFeature })}
                onReshape={(generator) =>
                  builder.reshape(newFeature.objectid, newFeature.className, generator)
                }
              />
            ) : (
              <Inspector
                feature={feature ?? unfound}
                onSelect={select}
                onSelectMany={selectMany}
                onShowCurrent={(id) => void selectCurrent(id)}
                onShowDefect={setDefect}
                onNeedChangeSet={onNeedChangeSet}
                onFrame={requestFrame}
              />
            )))}
      </aside>

      <StatusBar status={viewStatus} selected={selectedName} />
    </div>
  );
}
