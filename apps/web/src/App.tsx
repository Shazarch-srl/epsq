import {
  collectCreations,
  type FeatureDetail,
  type FeatureVersionRecord,
  type NewFeature,
} from "@gromatica/core";
import { label } from "@gromatica/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useResource } from "./api.ts";
import { BottomPanel } from "./BottomPanel.tsx";
import { ChangeSetBar, StartChangeSet } from "./ChangeSetBar.tsx";
import { CommandsProvider } from "./commands.tsx";
import { EditingProvider, useEditing } from "./editing.tsx";
import { HelpProvider, PanelHelp } from "./help.tsx";
import { useImportPicker } from "./ImportPackage.tsx";
import { Inspector, NewFeatureInspector } from "./Inspector.tsx";
import { FoldButton, Splitter, useLayout } from "./layout.tsx";
import { ModelTree } from "./ModelTree.tsx";
import { CreatedInChangeSet, NewBuildingPanel, useNewBuilding } from "./new-building.tsx";
import { StatusBar, type ViewStatus } from "./StatusBar.tsx";
import { ViewportPanel } from "./viewport/ViewportPanel.tsx";

/** Application frame. Regions follow docs/ux/guidelines.md. */
export function App() {
  return (
    <CommandsProvider>
      <HelpProvider>
        <EditingProvider>
          <Editor />
        </EditingProvider>
      </HelpProvider>
    </CommandsProvider>
  );
}

function Editor() {
  const editing = useEditing();
  const { dataVersion } = editing;
  // One selection: a feature of the model by row id, or one created in the change set.
  const [selectedId, setSelectedId] = useState<number>();
  const [selectedNew, setSelectedNew] = useState<string>();
  const select = useCallback((id: number | undefined) => {
    setSelectedId(id);
    setSelectedNew(undefined);
  }, []);
  const selectNew = useCallback((objectid: string) => {
    setSelectedNew(objectid);
    setSelectedId(undefined);
  }, []);
  const builder = useNewBuilding(selectNew);
  const [draft, setDraft] = useState<{ readonly feature: NewFeature }>();
  /** Select a feature created in the change set and point the 3D view at it. */
  const showNew = useCallback(
    (feature: NewFeature) => {
      selectNew(feature.objectid);
      setDraft({ feature });
    },
    [selectNew],
  );
  const importer = useImportPicker(showNew);
  const { open: openChangeSet, canEdit } = editing;
  const created = useMemo(
    () =>
      openChangeSet === undefined || !canEdit
        ? new Map<string, NewFeature>()
        : collectCreations(openChangeSet.changeSet.operations),
    [openChangeSet, canEdit],
  );
  // Removed, or committed and so in the model: then it is selected no more.
  const newFeature = selectedNew === undefined ? undefined : created.get(selectedNew);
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
  const inspectorNeeded =
    builder.stage !== "idle" || importer.panel !== undefined || needing !== undefined;
  const unfold = layout.toggle;
  useEffect(() => {
    if (inspectorNeeded && !sizes.rightOpen) unfold("right");
  }, [inspectorNeeded, sizes.rightOpen, unfold]);
  const feature = useResource<FeatureDetail>(
    selectedId === undefined ? null : `/features/${selectedId}`,
    dataVersion,
  );
  const objectid = feature?.status === "ok" ? feature.data.objectid : undefined;

  /** Select the current version of a feature: commits give features new row ids. */
  const selectCurrent = useCallback(
    async (target: string) => {
      const response = await fetch(`/api/history?objectid=${encodeURIComponent(target)}`);
      if (!response.ok) return;
      const versions = (await response.json()) as FeatureVersionRecord[];
      const current = versions.find((v) => v.terminationDate === undefined);
      if (current !== undefined) select(current.id);
    },
    [select],
  );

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
    document.title = title === undefined ? "Gromatica" : `${title} · Gromatica`;
  }, [title]);

  return (
    <div className={sizes.bottomOpen ? "frame" : "frame bottom-folded"} style={layout.style}>
      <ChangeSetBar
        onCommitted={() => {
          // A new feature selected is in the model now: select what was committed.
          const committed = objectid ?? selectedNew;
          if (committed !== undefined) void selectCurrent(committed);
        }}
      />

      <nav
        className={sizes.leftOpen ? "panel model-tree" : "panel model-tree folded"}
        aria-label="Model"
      >
        <div className="panel-heading">
          {sizes.leftOpen && <h2 className="panel-title">Model</h2>}
          {sizes.leftOpen && <PanelHelp topic="model" name="the Model panel" />}
          <FoldButton
            panel="left"
            name="the model panel"
            open={sizes.leftOpen}
            onToggle={() => layout.toggle("left")}
          />
        </div>
        {sizes.leftOpen && (
          <ModelTree
            selected={feature?.status === "ok" ? feature.data : undefined}
            onSelect={select}
            version={dataVersion}
            hidden={hiddenClasses}
            onHidden={setHiddenClasses}
          />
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
          onSelectNew={selectNew}
          dataVersion={dataVersion}
          builder={builder}
          draft={draft}
          onImport={importer.pick}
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
        {sizes.rightOpen &&
          needing !== undefined &&
          (editing.open === undefined ? (
            <StartChangeSet
              purpose={needing.purpose}
              onStarted={() => {
                setNeeding(undefined);
                needing.then();
              }}
              onCancel={() => setNeeding(undefined)}
            />
          ) : null)}
        {sizes.rightOpen &&
          (needing === undefined || editing.open !== undefined) &&
          (importer.panel ??
            (builder.stage === "idle" ? (
              <>
                <CreatedInChangeSet selected={newFeature?.objectid} onShow={showNew} />
                {newFeature === undefined ? (
                  <Inspector
                    feature={feature}
                    onSelect={select}
                    onShowCurrent={(id) => void selectCurrent(id)}
                    onNeedChangeSet={onNeedChangeSet}
                  />
                ) : (
                  <NewFeatureInspector
                    key={newFeature.objectid}
                    feature={newFeature}
                    onShow={() => setDraft({ feature: newFeature })}
                    onReshape={(generator) => void builder.reshape(newFeature.objectid, generator)}
                  />
                )}
              </>
            ) : (
              <NewBuildingPanel builder={builder} />
            )))}
      </aside>

      <section className="panel findings" aria-label="Findings, history and sources">
        <BottomPanel
          objectid={objectid}
          onSelect={select}
          onSelectObject={(id) => void selectCurrent(id)}
          open={sizes.bottomOpen}
          onToggle={() => layout.toggle("bottom")}
        />
      </section>

      <StatusBar
        status={viewStatus}
        selected={
          newFeature !== undefined
            ? `New ${label(newFeature.className).toLowerCase()}`
            : feature?.status === "ok"
              ? (feature.data.name ?? feature.data.objectid)
              : undefined
        }
      />
    </div>
  );
}
