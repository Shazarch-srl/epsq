import type { FeatureDetail, NewFeature } from "@gromatica/core";
import { decodeMeshBatch, type MeshBatch, type Vec3 } from "@gromatica/geometry";
import { useCallback, useEffect, useRef, useState } from "react";
import { useEditing } from "../editing.tsx";
import { SEVERITY, useOpenFindings, worst } from "../findings.tsx";
import { Welcome } from "../help.tsx";
import { type NewBuilding, planCenter, useDrafts } from "../new-building.tsx";
import { ErrorState } from "../states.tsx";
import { createThreeViewport } from "./three-viewport.ts";
import type { MarkSeverity, Viewport, ViewportColors } from "./viewport.ts";

/** Half-side of the area loaded around a point, in metres. */
const RADIUS = 400;
/** Most features one area load shows; more means the area is shown partially. */
const LIMIT = 3000;
const TILESET = "/api/tiles/tileset.json";

type Area =
  | { readonly kind: "bbox"; readonly bbox: readonly [number, number, number, number] }
  | { readonly kind: "near"; readonly point: Vec3 };

type Load =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string; readonly retry: () => void }
  | { readonly status: "ok"; readonly count: number; readonly partial: boolean };

/**
 * The 3D view: loads the area around the selection and wherever the camera stops, keeps the
 * selection in sync with the tree and inspector, and shows context tiles when configured.
 */
export function ViewportPanel(props: {
  readonly selectedId: number | undefined;
  readonly feature: FeatureDetail | undefined;
  readonly onSelect: (id: number | undefined) => void;
  /** A new value reloads the shown area: a commit replaces feature versions. */
  readonly dataVersion: number;
  readonly builder: NewBuilding;
  /** A feature created in the open change set to show; a new object shows it again. */
  readonly draft: { readonly feature: NewFeature } | undefined;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<Viewport>(undefined);
  const shown = useRef(new Set<number>());
  const loadedAt = useRef<Vec3>(undefined);
  const pickedInView = useRef(false);
  const triedAround = useRef<number>(undefined);
  const abort = useRef<AbortController>(undefined);
  const onSelect = useRef(props.onSelect);
  onSelect.current = props.onSelect;
  const builder = useRef(props.builder);
  builder.current = props.builder;
  const [load, setLoad] = useState<Load>({ status: "idle" });
  const drafts = useRef<MeshBatch>(undefined);
  const [heading, setHeading] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);

  const loadArea = useCallback(async (area: Area): Promise<boolean> => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setLoad({ status: "loading" });
    const query =
      area.kind === "bbox"
        ? `bbox=${area.bbox.join(",")}`
        : `near=${area.point.join(",")}&radius=${RADIUS}`;
    try {
      const response = await fetch(`/api/meshes?${query}&limit=${LIMIT}`, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`the Gromatica server answered HTTP ${response.status}.`);
      const batch = decodeMeshBatch(await response.arrayBuffer());
      viewportRef.current?.showFeatures(batch);
      // Drafts are drawn in the frame the first area sets: draw any that came before it.
      viewportRef.current?.showDrafts(drafts.current);
      shown.current = new Set(batch.features.map((f) => f.id));
      loadedAt.current = area.kind === "near" ? area.point : batch.origin;
      setLoad({
        status: "ok",
        count: batch.features.length,
        partial: batch.features.length >= LIMIT,
      });
      return true;
    } catch (error: unknown) {
      if (controller.signal.aborted) return false;
      const message = error instanceof Error ? error.message : String(error);
      setLoad({ status: "error", message, retry: () => void loadArea(area) });
      return false;
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const viewport = createThreeViewport(canvas, tokenColors(), {
      onPick: (id) => {
        pickedInView.current = true;
        onSelect.current(id);
      },
      onMoveEnd: (target) => {
        const at = loadedAt.current;
        if (at !== undefined && distance(at, target) > RADIUS / 2) {
          void loadArea({ kind: "near", point: target });
        }
      },
      onHeading: setHeading,
      onDrawPoint: (point) => builder.current.addCorner(point),
    });
    viewportRef.current = viewport;

    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const recolor = () => viewport.setColors(tokenColors());
    scheme.addEventListener("change", recolor);

    // Context tiles are optional: the server answers 404 when none are configured.
    fetch(TILESET, { method: "HEAD" })
      .then((response) => {
        if (response.ok) viewport.showContext(TILESET);
      })
      .catch(() => undefined);

    return () => {
      abort.current?.abort();
      scheme.removeEventListener("change", recolor);
      viewport.dispose();
      viewportRef.current = undefined;
    };
  }, [loadArea]);

  const findings = useOpenFindings();
  const marks = new Map<string, MarkSeverity>();
  for (const [objectid, list] of findings) {
    const severity = worst(list);
    if (severity !== undefined) marks.set(objectid, severity);
  }
  // A key that changes only when the marks do, so the effect does not run every render.
  const marksKey = JSON.stringify([...marks]);
  useEffect(() => {
    viewportRef.current?.mark(new Map(JSON.parse(marksKey) as [string, MarkSeverity][]));
  }, [marksKey]);
  const severities = [...new Set(marks.values())];

  const { stage, corners, built } = props.builder;
  const drawing = stage === "drawing";
  useEffect(() => {
    viewportRef.current?.setTool(drawing ? "draw" : "select");
  }, [drawing]);
  useEffect(() => {
    viewportRef.current?.showSketch(drawing ? corners.map((c) => c.ecef) : []);
  }, [drawing, corners]);
  const draftBatch = useDrafts(
    stage === "shaping" && built?.ok === true ? built.feature : undefined,
  );
  drafts.current = draftBatch;
  useEffect(() => {
    viewportRef.current?.showDrafts(draftBatch);
  }, [draftBatch]);
  const editing = useEditing();

  // While drawing, the keys work wherever focus is, except where they type or press.
  useEffect(() => {
    if (!drawing) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (target instanceof HTMLSelectElement) return;
      const pressing = target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement;
      const b = builder.current;
      const action = {
        Enter: pressing ? undefined : b.finish,
        Escape: b.cancel,
        Backspace: b.undo,
      }[event.key];
      if (action === undefined) return;
      event.preventDefault();
      action();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawing]);

  const { selectedId, feature, dataVersion } = props;
  useEffect(() => {
    const at = loadedAt.current;
    if (dataVersion > 0 && at !== undefined) void loadArea({ kind: "near", point: at });
  }, [dataVersion, loadArea]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === undefined) return;
    const fromView = pickedInView.current;
    pickedInView.current = false;
    viewport.select(selectedId);
    if (selectedId === undefined || fromView || shown.current.has(selectedId)) {
      if (selectedId !== undefined && !fromView) viewport.frame(selectedId);
      return;
    }
    // Not shown yet: load the area around it, once per selection (children are never shown
    // on their own, so a second try would load the same area again).
    if (feature?.id !== selectedId || feature.envelope === undefined) return;
    if (triedAround.current === selectedId) return;
    triedAround.current = selectedId;
    const { min, max } = feature.envelope;
    const cx = (min[0] + max[0]) / 2;
    const cy = (min[1] + max[1]) / 2;
    void loadArea({
      kind: "bbox",
      bbox: [cx - RADIUS, cy - RADIUS, cx + RADIUS, cy + RADIUS],
    }).then((loaded) => {
      if (!loaded) return;
      viewport.select(selectedId);
      viewport.frame(selectedId);
    });
  }, [selectedId, feature, loadArea]);

  const { draft } = props;
  /** A draft asked for before it was drawn, e.g. right after an import opened its change set. */
  const pendingDraft = useRef<string>(undefined);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (draft === undefined || viewport === undefined) return;
    const objectid = draft.feature.objectid;
    pendingDraft.current = undefined;
    if (viewport.frameDraft(objectid)) return;
    pendingDraft.current = objectid;
    // Not drawn yet (nothing shown so far): show the area around it first.
    const center = planCenter(draft.feature);
    if (center === undefined) return;
    const [x, y] = center;
    void loadArea({ kind: "bbox", bbox: [x - RADIUS, y - RADIUS, x + RADIUS, y + RADIUS] }).then(
      (loaded) => {
        if (loaded && pendingDraft.current === objectid && viewport.frameDraft(objectid)) {
          pendingDraft.current = undefined;
        }
      },
    );
  }, [draft, loadArea]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: new drafts may include the pending one.
  useEffect(() => {
    const objectid = pendingDraft.current;
    if (objectid !== undefined && viewportRef.current?.frameDraft(objectid)) {
      pendingDraft.current = undefined;
    }
  }, [draftBatch]);

  const frameSelection = () => {
    if (selectedId !== undefined) viewportRef.current?.frame(selectedId);
  };
  const frameAll = () => viewportRef.current?.frameAll();
  const faceNorth = () => viewportRef.current?.faceNorth();
  const shownSomething = load.status === "ok" || loadedAt.current !== undefined;

  return (
    <div className="viewport-stage">
      <canvas
        ref={canvasRef}
        className="viewport-canvas"
        tabIndex={0}
        aria-label={
          drawing
            ? "3D view, drawing a footprint. Click the ground to put down corners. Enter finishes, Backspace removes the last corner, Escape cancels."
            : "3D view. Drag to rotate, right-drag or arrow keys to pan, scroll to zoom. Click a building to select it, double-click to fly to it. F frames the selection, Home the whole area, N faces north, B starts a new building."
        }
        onKeyDown={(event) => {
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          if (drawing) return; // handled for the whole page below
          const action = {
            f: frameSelection,
            Home: frameAll,
            n: faceNorth,
            b: editing.canEdit && stage === "idle" ? props.builder.start : undefined,
          }[event.key];
          if (action === undefined) return;
          event.preventDefault();
          action();
        }}
      />
      <ViewportStatus load={load} hasSelection={selectedId !== undefined} />
      {shownSomething && (
        <div className="viewport-tools">
          <button
            type="button"
            className="button"
            aria-pressed={stage !== "idle"}
            disabled={!editing.canEdit || stage !== "idle"}
            onClick={() => {
              props.builder.start();
              canvasRef.current?.focus();
            }}
            title={
              editing.canEdit
                ? "Draw a new building's footprint, then give it heights and a roof (B)"
                : "Start or resume a change set to add buildings"
            }
          >
            New building
          </button>
          {!editing.canEdit && (
            <span className="viewport-hint muted">Start a change set to add buildings</span>
          )}
        </div>
      )}
      {severities.length > 0 && (
        <ul className="viewport-overlay viewport-legend" aria-label="Open findings in the 3D view">
          <li className="muted">Open findings</li>
          {(["error", "warning", "info"] as const)
            .filter((s) => severities.includes(s))
            .map((s) => (
              <li key={s}>
                <span className={`swatch mark-${s}`} aria-hidden="true" />
                {SEVERITY[s]}
              </li>
            ))}
        </ul>
      )}
      {shownSomething && (
        <div className="viewport-controls">
          <button
            type="button"
            className="viewport-control"
            onClick={faceNorth}
            title="Face north (N)"
            aria-label="Face north"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" style={{ rotate: `${-heading}rad` }}>
              <path d="M12 3 16 12h-8z" fill="currentColor" />
              <path d="M12 21 8 12h8z" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </button>
          <button
            type="button"
            className="viewport-control"
            onClick={frameSelection}
            disabled={selectedId === undefined}
            title="Frame the selection (F)"
            aria-label="Frame the selection"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
              />
              <rect x="9" y="9" width="6" height="6" rx="1" fill="currentColor" />
            </svg>
          </button>
          <button
            type="button"
            className="viewport-control"
            onClick={frameAll}
            title="Show the whole area (Home)"
            aria-label="Show the whole area"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M8 16l3-6 2 3 1.5-2L17 16z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            className="viewport-control"
            onClick={() => setHelpOpen(!helpOpen)}
            aria-expanded={helpOpen}
            aria-controls="viewport-help"
            title="How to move around"
            aria-label="How to move around"
          >
            ?
          </button>
        </div>
      )}
      {helpOpen && <NavigationHelp onClose={() => setHelpOpen(false)} />}
    </div>
  );
}

function NavigationHelp(props: { readonly onClose: () => void }) {
  return (
    <section
      id="viewport-help"
      className="viewport-overlay viewport-help"
      aria-label="How to move around"
      onKeyDown={(event) => event.key === "Escape" && props.onClose()}
    >
      <dl>
        <dt>Drag</dt>
        <dd>Turn around the point in the middle</dd>
        <dt>Right-drag, Shift+drag, arrows</dt>
        <dd>Move across the ground</dd>
        <dt>Scroll or pinch</dt>
        <dd>Zoom towards the pointer</dd>
        <dt>Click · double-click</dt>
        <dd>Select a building · and fly to it</dd>
        <dt>
          <kbd>F</kbd> · <kbd>Home</kbd> · <kbd>N</kbd>
        </dt>
        <dd>Frame the selection · show the whole area · face north</dd>
        <dt>
          <kbd>B</kbd>
        </dt>
        <dd>Draw a new building, in an open change set</dd>
      </dl>
      <button type="button" className="button" onClick={props.onClose}>
        Close
      </button>
    </section>
  );
}

function ViewportStatus(props: { readonly load: Load; readonly hasSelection: boolean }) {
  const { load } = props;
  switch (load.status) {
    case "idle":
      return props.hasSelection ? null : <Welcome />;
    case "loading":
      return (
        <p className="viewport-overlay viewport-status" role="status">
          Loading features in this area…
        </p>
      );
    case "error":
      return (
        <div className="viewport-overlay viewport-status">
          <ErrorState what="this area" message={load.message} retry={load.retry} />
        </div>
      );
    case "ok":
      return (
        <p className="viewport-overlay viewport-status" role="status">
          {load.partial
            ? `Showing ${load.count.toLocaleString()} features; this area has more, which are not loaded.`
            : `${load.count.toLocaleString()} feature${load.count === 1 ? "" : "s"} in this area`}
        </p>
      );
  }
}

/** Viewport colours come from design tokens, like every other colour in the UI. */
function tokenColors(): ViewportColors {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return {
    background: token("--color-viewport-background"),
    ground: token("--color-viewport-ground"),
    surface: token("--color-viewport-surface"),
    roof: token("--color-viewport-roof"),
    edge: token("--color-viewport-edge"),
    hover: token("--color-viewport-hover"),
    selection: token("--color-selection"),
    error: token("--color-error"),
    warning: token("--color-warning"),
    info: token("--color-info"),
    draft: token("--color-draft"),
  };
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
