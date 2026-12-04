import type { FeatureDetail, FeatureVersionRecord, NewFeature } from "@gromatica/core";
import { useCallback, useEffect, useState } from "react";
import { useResource } from "./api.ts";
import { BottomPanel } from "./BottomPanel.tsx";
import { ChangeSetBar } from "./ChangeSetBar.tsx";
import { CommandsProvider } from "./commands.tsx";
import { EditingProvider, useEditing } from "./editing.tsx";
import { HelpProvider, PanelHelp, useHelp } from "./help.tsx";
import { useImportPicker } from "./ImportPackage.tsx";
import { Inspector } from "./Inspector.tsx";
import { ModelTree } from "./ModelTree.tsx";
import { CreatedInChangeSet, NewBuildingPanel, useNewBuilding } from "./new-building.tsx";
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
  const { dataVersion } = useEditing();
  const builder = useNewBuilding();
  const [selectedId, setSelectedId] = useState<number>();
  const [draft, setDraft] = useState<{ readonly feature: NewFeature }>();
  const [hiddenClasses, setHiddenClasses] = useState<ReadonlySet<string>>(new Set());
  const importer = useImportPicker((feature) => setDraft({ feature }));
  const feature = useResource<FeatureDetail>(
    selectedId === undefined ? null : `/features/${selectedId}`,
    dataVersion,
  );
  const objectid = feature?.status === "ok" ? feature.data.objectid : undefined;

  /** Select the current version of a feature: commits give features new row ids. */
  const selectCurrent = useCallback(async (target: string) => {
    const response = await fetch(`/api/history?objectid=${encodeURIComponent(target)}`);
    if (!response.ok) return;
    const versions = (await response.json()) as FeatureVersionRecord[];
    const current = versions.find((v) => v.terminationDate === undefined);
    if (current !== undefined) setSelectedId(current.id);
  }, []);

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
  useEffect(() => {
    document.title = title === undefined ? "Gromatica" : `${title} · Gromatica`;
  }, [title]);

  return (
    <div className="frame">
      <ChangeSetBar
        onCommitted={() => {
          if (objectid !== undefined) void selectCurrent(objectid);
        }}
      />

      <nav className="panel model-tree" aria-label="Model">
        <div className="panel-heading">
          <h2 className="panel-title">Model</h2>
          <PanelHelp topic="model" name="the Model panel" />
        </div>
        <ModelTree
          selectedId={selectedId}
          onSelect={setSelectedId}
          version={dataVersion}
          hidden={hiddenClasses}
          onHidden={setHiddenClasses}
        />
      </nav>

      <main className="viewport" aria-label="Viewport">
        <ViewportPanel
          selectedId={selectedId}
          feature={feature?.status === "ok" ? feature.data : undefined}
          onSelect={setSelectedId}
          dataVersion={dataVersion}
          builder={builder}
          draft={draft}
          onImport={importer.pick}
          hiddenClasses={hiddenClasses}
        />
      </main>

      <aside className="panel inspector" aria-label="Inspector">
        <div className="panel-heading">
          <h2 className="panel-title">Inspector</h2>
          <NamesToggle />
          <PanelHelp topic="inspector" name="the Inspector" />
        </div>
        {importer.input}
        {importer.panel ??
          (builder.stage === "idle" ? (
            <>
              <CreatedInChangeSet onShow={(feature) => setDraft({ feature })} />
              <Inspector
                feature={feature}
                onSelect={setSelectedId}
                onShowCurrent={(id) => void selectCurrent(id)}
              />
            </>
          ) : (
            <NewBuildingPanel builder={builder} />
          ))}
      </aside>

      <section className="panel findings" aria-label="Findings, history and sources">
        <BottomPanel
          objectid={objectid}
          onSelect={setSelectedId}
          onSelectObject={(id) => void selectCurrent(id)}
        />
      </section>
    </div>
  );
}

/** Experts can show CityGML names beside the plain labels; newcomers never need to. */
function NamesToggle() {
  const help = useHelp();
  return (
    <label className="checkbox muted" title="Show CityGML names, e.g. bldg:roofType">
      <input
        type="checkbox"
        checked={help.showNames}
        onChange={(e) => help.setShowNames(e.target.checked)}
      />
      CityGML names
    </label>
  );
}
