import type { FeatureDetail, NewFeature } from "@gromatica/core";
import { decodeMeshBatch, type MeshBatch, type Vec3 } from "@gromatica/geometry";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { type Command, shortcutLabel, usePublishCommands } from "../commands.tsx";
import { useEditing } from "../editing.tsx";
import { SEVERITY, useOpenFindings, worst } from "../findings.tsx";
import { useHelp, Welcome } from "../help.tsx";
import { Icon } from "../icons.tsx";
import { type NewBuilding, planCenter, useDrafts } from "../new-building.tsx";
import { ErrorState } from "../states.tsx";
import { type Tool, ToolBar } from "./ToolBar.tsx";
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
  /** Pick an import package. */
  readonly onImport: () => void;
  /** Classes whose layer is off. */
  readonly hiddenClasses: ReadonlySet<string>;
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
  const closeHelp = useCallback(() => setHelpOpen(false), []);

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

  const { selectedId, feature, dataVersion, hiddenClasses } = props;
  useEffect(() => {
    viewportRef.current?.hideClasses(hiddenClasses);
  }, [hiddenClasses]);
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
  const nothingShown = shownSomething ? undefined : "Nothing is shown yet";

  const tools: Tool[][] = [
    [
      {
        name: "Select",
        icon: "select",
        key: "v",
        pressed: !drawing,
        run: () => drawing && props.builder.cancel(),
      },
      {
        name: "New building",
        icon: "building",
        key: "b",
        pressed: stage !== "idle" && props.builder.kind === "building",
        unavailable: editing.canEdit
          ? stage === "idle"
            ? undefined
            : "A new feature is under way"
          : "Start or resume a change set to add buildings",
        run: () => {
          props.builder.start("building");
          canvasRef.current?.focus();
        },
      },
      {
        name: "New land use area",
        icon: "parcel",
        key: "l",
        pressed: stage !== "idle" && props.builder.kind === "area",
        unavailable: editing.canEdit
          ? stage === "idle"
            ? undefined
            : "A new feature is under way"
          : "Start or resume a change set to add areas",
        run: () => {
          props.builder.start("area");
          canvasRef.current?.focus();
        },
      },
      {
        name: "Import from Blender…",
        icon: "import",
        key: "i",
        unavailable:
          editing.person === undefined ? "Read-only: no person is identified" : undefined,
        run: props.onImport,
      },
    ],
    [
      {
        name: "Frame the selection",
        icon: "frame",
        key: "f",
        unavailable: selectedId === undefined ? "Select a feature first" : undefined,
        run: frameSelection,
      },
      {
        name: "Show the whole area",
        icon: "area",
        key: "a",
        also: ["Home"],
        unavailable: nothingShown,
        run: frameAll,
      },
    ],
    [
      {
        name: "Keys and navigation",
        icon: "help",
        key: "?",
        pressed: helpOpen,
        run: () => setHelpOpen((open) => !open),
      },
    ],
  ];
  const north: Command = {
    name: "Face north",
    key: "n",
    unavailable: nothingShown,
    run: faceNorth,
  };
  usePublishCommands("viewport", [...tools.flat(), north]);

  return (
    <div className="viewport-stage">
      <canvas
        ref={canvasRef}
        className="viewport-canvas"
        tabIndex={0}
        aria-label={
          drawing
            ? "3D view, drawing a footprint. Click the ground to put down corners. Enter finishes, Backspace removes the last corner, Escape cancels."
            : "3D view. Drag to rotate, right-drag or arrow keys to pan, scroll to zoom. Click a building to select it, double-click to fly to it. Question mark lists the keys."
        }
      />
      <ViewportStatus load={load} hasSelection={selectedId !== undefined} />
      <ToolBar groups={tools} />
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
        <button
          type="button"
          className="viewport-control viewport-north"
          onClick={faceNorth}
          title="Face north (N)"
          aria-label="Face north"
          aria-keyshortcuts="N"
        >
          <Icon name="north" style={{ rotate: `${-heading}rad` }} />
        </button>
      )}
      {helpOpen && <NavigationHelp tools={tools.flat()} onClose={closeHelp} />}
    </div>
  );
}

/** The keys and gestures of the 3D view and its tools: the shortcut sheet where you are. */
function NavigationHelp(props: { readonly tools: readonly Tool[]; readonly onClose: () => void }) {
  const { onClose } = props;
  const help = useHelp();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <section id="viewport-help" className="viewport-overlay viewport-help" aria-label="Keys">
      <dl>
        <dt>Drag</dt>
        <dd>Turn around the point in the middle</dd>
        <dt>Right-drag, Shift+drag, arrows</dt>
        <dd>Move across the ground</dd>
        <dt>Scroll or pinch</dt>
        <dd>Zoom towards the pointer</dd>
        <dt>Click · double-click</dt>
        <dd>Select a building · and fly to it</dd>
        {props.tools.map((tool) => (
          <Fragment key={tool.name}>
            <dt>
              <kbd>{shortcutLabel(tool)}</kbd>
            </dt>
            <dd>{tool.name}</dd>
          </Fragment>
        ))}
        <dt>
          <kbd>N</kbd>
        </dt>
        <dd>Face north</dd>
        <dt>
          <kbd>⌘K</kbd> / <kbd>Ctrl+K</kbd>
        </dt>
        <dd>Ask Gromatica</dd>
      </dl>
      <div className="viewport-help-actions">
        <button type="button" className="link-button" onClick={() => help.open("view")}>
          More about the 3D view
        </button>
        <button type="button" className="button" onClick={props.onClose}>
          Close
        </button>
      </div>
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
