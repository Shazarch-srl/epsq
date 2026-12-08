import {
  collectMerges,
  collectReshapes,
  collectSplits,
  type FeatureDetail,
  type NewFeature,
} from "@epsq/core";
import {
  BUILDING_CLASS,
  BUILDING_PART_CLASS,
  decodeMeshBatch,
  type MeshBatch,
  type Vec3,
} from "@epsq/geometry";
import { classLabel, faceOf } from "@epsq/schema";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityMonitor, useBeginActivity } from "../activity.tsx";
import { send } from "../api.ts";
import type { DefectLines, HeightsHere, MapLayer, TerrainLayer } from "../api-types.ts";
import type { Member } from "../Completeness.tsx";
import { type Command, shortcutLabel, usePublishCommands } from "../commands.tsx";
import { useEditing } from "../editing.tsx";
import { SEVERITY, useOpenFindings, worst } from "../findings.tsx";
import type { Grouper } from "../group.tsx";
import { Term, useHelp, Welcome } from "../help.tsx";
import { Icon, isIconName } from "../icons.tsx";
import { MAKERS, type Maker } from "../makers.ts";
import type { Merger } from "../merge.tsx";
import { type Builder, planCenter, rectangleToggle, useDrafts } from "../new-feature.tsx";
import type { Opener } from "../openings.tsx";
import { useReferenceView } from "../reference-view.tsx";
import type { RoofCorrector, RoofTarget } from "../roof-correction.tsx";
import type { ViewStatus } from "../StatusBar.tsx";
import type { Splitter } from "../split.tsx";
import { ErrorState } from "../states.tsx";
import { isPointKind } from "../tool-inputs.ts";
import { type DrawnTerrain, useMapLayerView } from "./map-view.ts";
import { type Tool, ToolBar } from "./ToolBar.tsx";
import { createThreeViewport } from "./three-viewport.ts";
import type {
  MarkSeverity,
  PickedFeature,
  PointerMode,
  PointerRay,
  TerrainDetail,
  ViewAppearance,
  Viewport,
  ViewportColors,
} from "./viewport.ts";

/** Half-side of the area loaded around a point, in metres. */
const RADIUS = 400;
/** The largest half-side loaded when the view is zoomed out. */
const MAX_REACH = 1500;
/** Most features one area load shows; more means the area is shown partially. */
const LIMIT = 3000;
const TILESET = "/api/tiles/tileset.json";
/** Where the camera last stopped (Earth-centred), so the editor opens where you left it. */
const VIEW_KEY = "epsq.viewAt";
const APPEARANCE_KEY = "epsq.viewAppearance";
const DEFAULT_APPEARANCE: ViewAppearance = { rendering: "shaded", grid: true, edges: true };

type Area =
  | { readonly kind: "bbox"; readonly bbox: readonly [number, number, number, number] }
  | { readonly kind: "near"; readonly point: Vec3; readonly radius?: number };

interface FeatureExtent {
  readonly bbox: Extract<Area, { kind: "bbox" }>["bbox"];
  readonly corners: readonly Vec3[];
}

interface AreaLoad {
  readonly signal: AbortSignal;
  readonly onShown: () => void;
}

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
  /** Selects a feature of the model; undefined clears any selection, a new feature's too. */
  readonly onSelect: (id: number | undefined) => void;
  /** The feature created in the open change set that is selected, by objectid. */
  readonly selectedNew: string | undefined;
  readonly onSelectNew: (objectid: string) => void;
  /** Features selected together, by objectid; empty unless two or more are. */
  readonly group: ReadonlySet<string>;
  /** Add a feature to the selection, or take it out (Shift+click). */
  readonly onToggle: (feature: PickedFeature) => void;
  /** Select these features, or add them to the selection. */
  readonly onSelectMany: (features: readonly PickedFeature[], add: boolean) => void;
  /** A new value points the view at the selection. */
  readonly frameRequest: number;
  /** Where a defect in the stored data is, Earth-centred lines; empty for none (R5). */
  readonly defect: DefectLines;
  /** A new value reloads the shown area: a commit replaces feature versions. */
  readonly dataVersion: number;
  readonly builder: Builder;
  readonly corrector: RoofCorrector;
  readonly splitter: Splitter;
  readonly merger: Merger;
  readonly opener: Opener;
  readonly grouper: Grouper;
  /** The features selected together, with their row ids when the 3D view gave them. */
  readonly members: readonly Member[];
  /** A feature created in the open change set to show; a new object shows it again. */
  readonly draft: { readonly feature: NewFeature } | undefined;
  /** Pick an import package. */
  readonly onImport: () => void;
  /** A file dropped on the 3D view, to import as the Import… button would. */
  readonly onDropFile: (files: readonly File[]) => void;
  /** Terrain reference layers (ADR-0021), and those turned off. */
  readonly terrains: readonly TerrainLayer[];
  readonly hiddenTerrains: ReadonlySet<string>;
  readonly seeThroughTerrains: ReadonlySet<string>;
  /** Map layers (ADR-0022), and those turned off. */
  readonly mapLayers: readonly MapLayer[];
  readonly hiddenMapLayers: ReadonlySet<string>;
  /** Where something being imported would go, Earth-centred lines; empty for none. */
  readonly placement: DefectLines;
  /** Classes whose layer is off. */
  readonly hiddenClasses: ReadonlySet<string>;
  /** No change set is open: ask for one in place, then go on with `then`. */
  readonly onNeedChangeSet: (purpose: string, then: () => void) => void;
  /** Reports what the view shows and where the pointer is, for the status bar. */
  readonly onStatus: (patch: Partial<ViewStatus>) => void;
}) {
  const begin = useBeginActivity();
  const references = useReferenceView();
  const { pointRequest, requestPoint, provideSurfaces, drewSurfaces } = references;
  const onPoint = useRef(pointRequest?.onPoint);
  onPoint.current = pointRequest?.onPoint;
  /** A vector layer's feature clicked, and its attributes once read. */
  const [identified, setIdentified] = useState<{
    layer: string;
    index: number;
    properties?: Record<string, unknown>;
    problem?: string;
  }>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<Viewport>(undefined);
  const shown = useRef(new Set<number>());
  const shownObjectids = useRef(new Set<string>());
  const loadedAt = useRef<Vec3>(undefined);
  /** Half-side of the area last loaded, in metres. */
  const loadedRadius = useRef(RADIUS);
  const pickedInView = useRef(false);
  const triedAround = useRef<number>(undefined);
  const abort = useRef<AbortController>(undefined);
  const onSelect = useRef(props.onSelect);
  onSelect.current = props.onSelect;
  const onSelectNew = useRef(props.onSelectNew);
  onSelectNew.current = props.onSelectNew;
  const onToggle = useRef(props.onToggle);
  onToggle.current = props.onToggle;
  const onSelectMany = useRef(props.onSelectMany);
  onSelectMany.current = props.onSelectMany;
  const [hover, setHover] = useState<{ feature: PickedFeature; x: number; y: number }>();
  const [mode, setMode] = useState<PointerMode>("navigate");
  const [lastMade, setLastMade] = useState<Maker>(MAKERS[0] as Maker);
  const onStatus = useRef(props.onStatus);
  onStatus.current = props.onStatus;
  const builder = useRef(props.builder);
  builder.current = props.builder;
  const splitter = useRef(props.splitter);
  splitter.current = props.splitter;
  const opener = useRef(props.opener);
  opener.current = props.opener;
  const lastRay = useRef<PointerRay | undefined>(undefined);
  // The last line of sight over the view: the wall to look at once the pointer is on a button.
  const lastWallRay = useRef<PointerRay | undefined>(undefined);
  const [load, setLoad] = useState<Load>({ status: "idle" });
  const lastLoaded = useRef<Load>({ status: "idle" });
  const locating = useRef<{ controller: AbortController; pending: boolean }>(undefined);
  const drafts = useRef<MeshBatch>(undefined);
  const [heading, setHeading] = useState(0);
  const [appearance, setAppearance] = useState(savedAppearance);
  const currentAppearance = useRef(appearance);
  currentAppearance.current = appearance;
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const closeHelp = useCallback(() => setHelpOpen(false), []);

  const loadArea = useCallback(
    async (area: Area, follow?: AreaLoad): Promise<boolean> => {
      if (follow?.signal.aborted) return false;
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      const signal =
        follow === undefined
          ? controller.signal
          : AbortSignal.any([controller.signal, follow.signal]);
      const end = begin("Loading this area");
      setLoad({ status: "loading" });
      viewportRef.current?.showLoading(
        area.kind === "near" ? { centre: area.point, radius: area.radius ?? RADIUS } : undefined,
      );
      const query =
        area.kind === "bbox"
          ? `bbox=${area.bbox.join(",")}`
          : `near=${area.point.join(",")}&radius=${area.radius ?? RADIUS}`;
      try {
        const response = await fetch(`/api/meshes?${query}&limit=${LIMIT}`, {
          signal,
        });
        if (!response.ok) throw new Error(`the EPSq server answered HTTP ${response.status}.`);
        const bytes = await response.arrayBuffer();
        if (signal.aborted) return false;
        const batch = decodeMeshBatch(bytes);
        viewportRef.current?.showFeatures(batch);
        drewSurfaces();
        // Drafts are drawn in the frame the first area sets: draw any that came before it.
        viewportRef.current?.showDrafts(drafts.current);
        shown.current = new Set(batch.features.map((f) => f.id));
        shownObjectids.current = new Set(batch.features.map((f) => f.objectid));
        loadedAt.current = area.kind === "near" ? area.point : batch.origin;
        const [minX, minY, maxX, maxY] = area.kind === "bbox" ? area.bbox : [0, 0, 0, 0];
        loadedRadius.current =
          area.kind === "near" ? (area.radius ?? RADIUS) : Math.max(maxX - minX, maxY - minY) / 2;
        onStatus.current({ shown: { centre: loadedAt.current, radius: loadedRadius.current } });
        lastLoaded.current = {
          status: "ok",
          count: batch.features.filter((f) => f.parent === undefined).length,
          partial: batch.features.filter((f) => f.parent === undefined).length >= LIMIT,
        };
        setLoad(lastLoaded.current);
        follow?.onShown();
        return true;
      } catch (error: unknown) {
        if (signal.aborted) return false;
        const message = error instanceof Error ? error.message : String(error);
        setLoad({ status: "error", message, retry: () => void loadArea(area, follow) });
        return false;
      } finally {
        end();
        // A newer load draws its own outline.
        if (abort.current === controller) {
          viewportRef.current?.showLoading(undefined);
          if (signal.aborted) setLoad(lastLoaded.current);
        }
      }
    },
    [begin, drewSurfaces],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const initial = new AbortController();
    let endContext: (() => void) | undefined;
    // The pointer's coordinates come from the server (PostGIS); one request at a time, and
    // only the latest point counts.
    const pointer = {
      next: null as Vec3 | undefined | null,
      busy: false,
      async follow() {
        if (pointer.busy || pointer.next === null) return;
        const point = pointer.next;
        pointer.next = null;
        if (point === undefined) {
          onStatus.current({ pointer: undefined });
          return;
        }
        pointer.busy = true;
        const sent = await send<{ points: Vec3[]; srid: number }>("POST", "/transform", {
          to: "database",
          points: [point],
        });
        pointer.busy = false;
        const at = sent.ok ? sent.data.points[0] : undefined;
        if (sent.ok && at !== undefined && pointer.next === null) {
          onStatus.current({ pointer: { at, srid: sent.data.srid } });
        }
        void pointer.follow();
      },
    };
    const viewport = createThreeViewport(canvas, tokenColors(), currentAppearance.current, {
      onPick: (feature, add) => {
        if (add) {
          if (feature !== undefined) onToggle.current(feature);
          return;
        }
        pickedInView.current = true;
        onSelect.current(feature?.id);
      },
      onBoxSelect: (features, add) => onSelectMany.current(features, add),
      onHover: (feature, at) => setHover(feature === undefined ? undefined : { feature, ...at }),
      onPickDraft: (objectid) => onSelectNew.current(objectid),
      onMoveEnd: (target, reach) => {
        setTerrainView({ target, reach });
        localStorage.setItem(VIEW_KEY, JSON.stringify(target));
        if (locating.current?.pending) return;
        const at = loadedAt.current;
        if (at === undefined) return;
        // Load again when the camera moved away, or zoomed out past what is loaded.
        const radius = Math.min(Math.max(reach, RADIUS), MAX_REACH);
        const covered = loadedRadius.current;
        if (distance(at, target) > covered / 2 || radius > covered) {
          void loadArea({ kind: "near", point: target, radius });
        }
      },
      onHeading: setHeading,
      onContextLoading: (loading) => {
        if (initial.signal.aborted) return;
        endContext?.();
        endContext = loading ? begin("Loading context tiles") : undefined;
      },
      onPointer: (point) => {
        pointer.next = point;
        void pointer.follow();
      },
      // Openings take the point on the wall under the pointer, not on the ground.
      onPointPick: (point, ray) =>
        opener.current.placing ? opener.current.pick(ray) : onPoint.current?.(point),
      // While an opening is placed, its rectangle follows the pointer on the wall.
      onPointerRay: (ray) => {
        lastRay.current = ray;
        if (ray !== undefined) lastWallRay.current = ray;
        if (!opener.current.placing) return;
        const sketch = opener.current.sketchAt(ray);
        viewportRef.current?.showSketch(sketch.points, sketch.closed);
      },
      onPickMapFeature: (layer, index) => setIdentified({ layer, index }),
      onDrawPoint: (point) =>
        splitter.current.drawing
          ? splitter.current.addPoint(point)
          : builder.current.addCorner(point),
    });
    viewportRef.current = viewport;
    provideSurfaces((objectid) => viewport.surfaceOf(objectid));

    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const recolor = () => viewport.setColors(tokenColors());
    scheme.addEventListener("change", recolor);

    // Context tiles are optional: the server answers 404 when none are configured.
    fetch(TILESET, { method: "HEAD", signal: initial.signal })
      .then((response) => {
        if (response.ok && !initial.signal.aborted) viewport.showContext(TILESET);
      })
      .catch(() => undefined);

    // Open on the city: where the camera last stopped, or around the model's first feature.
    // Also when the address names a feature, which may have ended since: its selection,
    // if it comes, loads its own area over this one.
    const endStartingArea = begin("Finding the opening view");
    void startingArea(initial.signal).then(async (area) => {
      endStartingArea();
      // A selection made meanwhile has loaded its own area; this one must not replace it.
      if (area === undefined || initial.signal.aborted || abort.current !== undefined) return;
      if (await loadArea(area)) viewport.frameAll();
    });

    return () => {
      initial.abort();
      endStartingArea();
      endContext?.();
      abort.current?.abort();
      abort.current = undefined;
      scheme.removeEventListener("change", recolor);
      viewport.dispose();
      viewportRef.current = undefined;
    };
  }, [begin, loadArea, provideSurfaces]);

  useEffect(() => {
    viewportRef.current?.setAppearance(appearance);
    try {
      localStorage.setItem(APPEARANCE_KEY, JSON.stringify(appearance));
    } catch {
      // The settings still work for this session when storage is disabled.
    }
  }, [appearance]);

  useEffect(() => {
    if (load.status === "loading") return;
    onStatus.current({
      area:
        load.status === "ok"
          ? load.partial
            ? `Showing ${load.count.toLocaleString()} features; this area has more, not loaded`
            : `${load.count.toLocaleString()} feature${load.count === 1 ? "" : "s"} in this area`
          : undefined,
    });
  }, [load]);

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

  const { stage, corners, built, objectid: buildingDraft } = props.builder;
  const drawing = stage === "drawing";
  const { drawing: cutting, cut } = props.splitter;
  const { placing: opening, sketchAt: openingSketchAt, preview: openingPreview } = props.opener;
  useEffect(() => {
    viewportRef.current?.setTool(
      drawing || cutting ? "draw" : opening || pointRequest !== undefined ? "point" : "select",
    );
  }, [drawing, cutting, opening, pointRequest]);
  const { rectangle } = props.builder;
  useEffect(() => {
    viewportRef.current?.setRectangle(rectangle);
  }, [rectangle]);
  const { corrector } = props;
  const shaped = stage === "shaping" && built?.ok === true ? built.feature : corrector.preview;
  const { stagedPreview, assembly, assembled } = props.builder;
  const buildingPreview =
    assembly?.target !== undefined &&
    (assembled?.ok === true || stagedPreview?.objectid === assembly.root)
      ? assembly.root
      : undefined;
  const { previews: pieces } = props.splitter;
  const { previews: joined, targets: joining } = props.merger;
  const previews = useMemo(
    () => [
      ...pieces,
      ...joined,
      ...(stagedPreview === undefined ? [] : [stagedPreview]),
      ...(shaped === undefined ? [] : [shaped]),
      ...(openingPreview === undefined ? [] : [openingPreview]),
    ],
    [shaped, stagedPreview, pieces, joined, openingPreview],
  );
  const {
    batch: draftBatch,
    shown: shownDrafts,
    failed: draftFailed,
    retry: retryDrafts,
  } = useDrafts(previews);
  drafts.current = draftBatch;
  useEffect(() => {
    viewportRef.current?.showDrafts(draftBatch);
  }, [draftBatch]);
  // The tool may already have added the feature while its first mesh is still arriving.
  const keepOutline =
    !cutting &&
    (stage === "shaping" || (stage === "idle" && props.selectedNew === buildingDraft)) &&
    !shownDrafts.has(shaped?.objectid ?? buildingDraft);
  useEffect(() => {
    if (opening && !drawing && !keepOutline && !cutting) {
      const sketch = openingSketchAt(lastRay.current);
      viewportRef.current?.showSketch(sketch.points, sketch.closed);
      return;
    }
    viewportRef.current?.showSketch(
      drawing || keepOutline ? corners.map((c) => c.ecef) : cutting ? cut.map((c) => c.ecef) : [],
      keepOutline && corners.length >= 3,
    );
  }, [drawing, corners, cutting, cut, opening, openingSketchAt, keepOutline]);
  const { selectedNew, group } = props;
  const [frameProblem, setFrameProblem] = useState<{
    readonly group: ReadonlySet<string>;
    readonly message: string;
    readonly retry: boolean;
  }>();
  useEffect(() => {
    viewportRef.current?.selectGroup(group);
    return () => {
      locating.current?.controller.abort();
      locating.current = undefined;
    };
  }, [group]);
  useEffect(() => {
    viewportRef.current?.setPointerMode(mode);
  }, [mode]);
  // ⌘A (Ctrl+A) selects every feature shown, except where text is typed.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "a") return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      const shownNow = viewportRef.current?.shownFeatures() ?? [];
      if (shownNow.length === 0) return;
      event.preventDefault();
      onSelectMany.current(shownNow, false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: new drafts are painted afresh.
  useEffect(() => {
    viewportRef.current?.selectDraft(selectedNew);
  }, [selectedNew, draftBatch]);
  const editing = useEditing();
  // Reshaped features are drawn as drafts, so their current shape is left out of the view.
  const reshaped = editing.canEdit ? editing.open?.changeSet.operations : undefined;
  const replaced = useMemo(
    () =>
      new Set([
        ...(reshaped === undefined
          ? []
          : [...collectReshapes(reshaped).keys()].filter((id) => shownDrafts.has(id))),
        ...(reshaped === undefined
          ? []
          : [...collectSplits(reshaped).values()]
              .filter((split) =>
                [split.feature, ...split.pieces].every((piece) => shownDrafts.has(piece.objectid)),
              )
              .map((split) => split.feature.objectid)),
        ...(reshaped === undefined
          ? []
          : [...collectMerges(reshaped).values()]
              .filter((merge) => shownDrafts.has(merge.feature.objectid))
              .flatMap((merge) => [merge.feature.objectid, ...merge.merged])),
        ...(joined.some((preview) => shownDrafts.has(preview.objectid))
          ? joining.map((t) => t.objectid)
          : []),
        ...(buildingPreview !== undefined && shownDrafts.has(buildingPreview)
          ? [buildingPreview]
          : []),
        ...(corrector.preview !== undefined && shownDrafts.has(corrector.preview.objectid)
          ? [corrector.preview.objectid]
          : []),
        ...(openingPreview !== undefined && shownDrafts.has(openingPreview.objectid)
          ? [openingPreview.objectid]
          : []),
        ...(pieces.every((piece) => shownDrafts.has(piece.objectid))
          ? pieces.slice(0, 1).map((p) => p.objectid)
          : []),
      ]),
    [
      reshaped,
      buildingPreview,
      corrector.preview,
      openingPreview,
      pieces,
      joined,
      joining,
      shownDrafts,
    ],
  );
  useEffect(() => {
    viewportRef.current?.hideReplaced(replaced);
  }, [replaced]);
  // Shapes side by side (roadmap R4): the shapes drafts replace, outlined over them.
  const [showBefore, setShowBefore] = useState(false);
  useEffect(() => {
    viewportRef.current?.showBefore(showBefore);
  }, [showBefore]);
  const outliningBefore = showBefore && replaced.size > 0;

  // A length typed while drawing puts the next corner that far towards the pointer.
  const [typed, setTyped] = useState("");
  const typedRef = useRef(typed);
  typedRef.current = typed;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new corner or step starts afresh.
  useEffect(() => setTyped(""), [drawing, corners.length]);
  // Guides last as long as the drawing; a guide that found no line says so until the next try.
  const [guides, setGuides] = useState(0);
  const [guideMissed, setGuideMissed] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new drawing starts without guides.
  useEffect(() => setGuides(0), [drawing]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the next corner clears it.
  useEffect(() => setGuideMissed(false), [drawing, corners.length]);

  // While drawing, the keys work wherever focus is, except where they type or press.
  useEffect(() => {
    if (!drawing) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (target instanceof HTMLSelectElement) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const pressing = target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement;
      const b = builder.current;
      // A point tool waits for a click; lengths and corners mean nothing to it.
      if (isPointKind(b.maker.kind)) return;
      const length = typedRef.current;
      if (/^[0-9.,]$/.test(event.key)) {
        event.preventDefault();
        setTyped((t) => (t + event.key.replace(",", ".")).slice(0, 9));
        return;
      }
      const action = {
        Enter: pressing
          ? undefined
          : length === ""
            ? b.finish
            : () => {
                const metres = Number(length);
                if (viewportRef.current?.putCornerAlong(metres) !== true) setTyped("");
              },
        Backspace: length === "" ? b.undo : () => setTyped((t) => t.slice(0, -1)),
      }[event.key];
      if (action === undefined) return;
      event.preventDefault();
      action();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawing]);

  // The wall an opening is placed in, or the one under the pointer, seen straight from outside.
  const faceWall = () => {
    const wall = opener.current.wallToFace(lastWallRay.current);
    if (wall !== undefined) viewportRef.current?.faceWall(wall);
  };
  // Once the tool closes, nothing is cut away before the wall any more.
  const openingsOpen = props.opener.target !== undefined;
  useEffect(() => {
    if (!openingsOpen) viewportRef.current?.faceWall(undefined);
  }, [openingsOpen]);
  const { faceRequests } = props.opener;
  // biome-ignore lint/correctness/useExhaustiveDependencies: each request from the panel looks once.
  useEffect(() => {
    if (faceRequests > 0) faceWall();
  }, [faceRequests]);
  // An opening put down, Enter adds it wherever focus is, except where it types or presses.
  const openingReady =
    props.opener.draft !== undefined && !opening && props.opener.built?.ok === true;
  useEffect(() => {
    if (!openingReady) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (target instanceof HTMLSelectElement || target instanceof HTMLButtonElement) return;
      if (target instanceof HTMLAnchorElement) return;
      if (target instanceof HTMLElement && target.tagName === "SUMMARY") return;
      event.preventDefault();
      void opener.current.add();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openingReady]);

  // While shaping, Enter adds the feature wherever focus is, except where it types or presses.
  const shaping = stage === "shaping";
  useEffect(() => {
    if (!shaping) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (target instanceof HTMLSelectElement || target instanceof HTMLButtonElement) return;
      if (target instanceof HTMLAnchorElement) return;
      if (target instanceof HTMLElement && target.tagName === "SUMMARY") return;
      event.preventDefault();
      void builder.current.add();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shaping]);

  const { selectedId, feature, dataVersion, hiddenClasses } = props;
  // An earlier version opened from the history is outlined over the current shape.
  const earlierId =
    feature !== undefined &&
    feature.id === selectedId &&
    feature.provenance.terminationDate !== undefined
      ? feature.id
      : undefined;
  const [earlier, setEarlier] = useState<
    { readonly id: number; readonly shown: boolean } | { readonly failed: string }
  >();
  const [earlierAttempt, setEarlierAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry reads it again.
  useEffect(() => {
    viewportRef.current?.showEarlier(undefined);
    setEarlier(undefined);
    if (earlierId === undefined) return;
    const controller = new AbortController();
    const end = begin("Loading the earlier shape");
    fetch(`/api/meshes?version=${earlierId}`, { signal: controller.signal })
      .then(async (response) => {
        // A version without geometry has no shape to outline.
        if (response.status === 404) return setEarlier({ id: earlierId, shown: false });
        if (!response.ok) throw new Error(`the EPSq server answered HTTP ${response.status}.`);
        const batch = decodeMeshBatch(await response.arrayBuffer());
        if (controller.signal.aborted) return;
        viewportRef.current?.showEarlier(batch);
        setEarlier({ id: earlierId, shown: true });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setEarlier({ failed: error instanceof Error ? error.message : String(error) });
      })
      .finally(end);
    return () => controller.abort();
  }, [earlierId, earlierAttempt, begin]);
  useEffect(() => {
    viewportRef.current?.hideClasses(hiddenClasses);
  }, [hiddenClasses]);
  useEffect(() => {
    const at = loadedAt.current;
    if (dataVersion > 0 && at !== undefined) {
      void loadArea({ kind: "near", point: at, radius: loadedRadius.current });
    }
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
    if (selectedNew !== undefined) viewportRef.current?.frameDraft(selectedNew);
    if (group.size === 0) return;
    const viewport = viewportRef.current;
    if (viewport === undefined) return;
    locating.current?.controller.abort();
    locating.current = undefined;
    setFrameProblem(undefined);
    const objectids = [...group];
    if (objectids.every((id) => shownObjectids.current.has(id)) && viewport.frameGroup(group))
      return;

    const request = { controller: new AbortController(), pending: true };
    locating.current = request;
    const { signal } = request.controller;
    void (async () => {
      const end = begin("Locating the selected features");
      const extent = await send<FeatureExtent | null>(
        "POST",
        "/features/extent",
        { objectids },
        signal,
      );
      end();
      if (signal.aborted) return;
      if (!extent.ok) {
        setFrameProblem({ group, message: extent.message, retry: true });
        return;
      }
      if (extent.data === null) {
        if (!viewport.frameGroup(group)) {
          setFrameProblem({
            group,
            message: "The selected features have no geometry to frame.",
            retry: false,
          });
        }
        return;
      }
      const {
        bbox: [minX, minY, maxX, maxY],
        corners,
      } = extent.data;
      const x = (minX + maxX) / 2;
      const y = (minY + maxY) / 2;
      await loadArea(
        {
          kind: "bbox",
          bbox: [
            Math.min(minX, x - RADIUS),
            Math.min(minY, y - RADIUS),
            Math.max(maxX, x + RADIUS),
            Math.max(maxY, y + RADIUS),
          ],
        },
        { signal, onShown: () => viewport.frameExtent(corners) },
      );
    })().finally(() => {
      request.pending = false;
    });
  };
  const nothingSelected =
    selectedId === undefined && selectedNew === undefined && group.size === 0
      ? "Nothing is selected"
      : undefined;
  const frameAll = () => viewportRef.current?.frameAll();
  const faceNorth = () => viewportRef.current?.faceNorth();
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new request frames.
  useEffect(() => {
    if (props.frameRequest > 0) frameSelection();
  }, [props.frameRequest]);
  useEffect(() => {
    viewportRef.current?.showDefect(props.defect);
  }, [props.defect]);
  useEffect(() => {
    viewportRef.current?.showPlacement(props.placement);
  }, [props.placement]);
  // Terrain layers (ADR-0021): each shown one's mesh, loaded once and kept while hidden.
  const terrainMeshes = useRef(new Map<string, MeshBatch>());
  /** Counts what the view draws of the terrain changing: map imagery lies on it. */
  const [terrainDrawn, setTerrainDrawn] = useState(0);
  const [terrainProblem, setTerrainProblem] = useState<{ name: string; message: string }>();
  const [terrainAttempt, setTerrainAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry loads them again.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === undefined) return;
    const shown = props.terrains.filter((t) => !props.hiddenTerrains.has(t.id));
    for (const id of terrainMeshes.current.keys()) {
      if (!shown.some((t) => t.id === id)) viewport.showTerrain(id, undefined);
    }
    setTerrainDrawn((n) => n + 1);
    setTerrainProblem(undefined);
    const controller = new AbortController();
    for (const layer of shown) {
      const cached = terrainMeshes.current.get(layer.id);
      if (cached !== undefined) {
        viewport.showTerrain(layer.id, cached);
        continue;
      }
      const end = begin(`Loading the terrain “${layer.name}”`);
      fetch(`/api/terrains/${layer.id}/mesh?side=${TERRAIN_SIDE}`, { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(`the EPSq server answered HTTP ${response.status}.`);
          const batch = decodeMeshBatch(await response.arrayBuffer());
          if (controller.signal.aborted) return;
          terrainMeshes.current.set(layer.id, batch);
          viewport.showTerrain(layer.id, batch);
          setTerrainDrawn((n) => n + 1);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setTerrainProblem({
            name: layer.name,
            message: error instanceof Error ? error.message : String(error),
          });
        })
        .finally(end);
    }
    return () => controller.abort();
  }, [props.terrains, props.hiddenTerrains, begin, terrainAttempt]);
  useEffect(() => {
    viewportRef.current?.seeThroughTerrain(props.seeThroughTerrains);
  }, [props.seeThroughTerrains]);
  // Close up, each shown layer's cells around what the camera looks at, finer than the whole;
  // the last detail stays until the next is there.
  const [terrainView, setTerrainView] = useState<{ target: Vec3; reach: number }>();
  const terrainDetails = useRef(new Map<string, TerrainDetail>());
  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry loads them again.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === undefined || terrainView === undefined) return;
    const { target } = terrainView;
    const radius = Math.max(DETAIL_RADIUS, terrainView.reach);
    const controller = new AbortController();
    for (const id of [...terrainDetails.current.keys()]) {
      const layer = props.terrains.find((t) => t.id === id);
      const finer = layer !== undefined && detailStep(layer, radius) < detailStep(layer);
      if (finer && !props.hiddenTerrains.has(id)) continue;
      terrainDetails.current.delete(id);
      viewport.showTerrainDetail(id, undefined);
      setTerrainDrawn((n) => n + 1);
    }
    for (const layer of props.terrains) {
      if (props.hiddenTerrains.has(layer.id)) continue;
      const step = detailStep(layer, radius);
      if (step >= detailStep(layer)) continue;
      const current = terrainDetails.current.get(layer.id);
      if (
        current !== undefined &&
        distance(current.centre, target) < current.radius / 3 &&
        detailStep(layer, current.radius) === step
      ) {
        continue;
      }
      const end = begin(`Loading the terrain “${layer.name}” close up`);
      const near = `near=${target.join(",")}&radius=${Math.round(radius)}`;
      fetch(`/api/terrains/${layer.id}/mesh?side=${TERRAIN_SIDE}&${near}`, {
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) throw new Error(`the EPSq server answered HTTP ${response.status}.`);
          const batch = decodeMeshBatch(await response.arrayBuffer());
          if (controller.signal.aborted) return;
          const detail = { batch, centre: target, radius };
          terrainDetails.current.set(layer.id, detail);
          viewport.showTerrainDetail(layer.id, detail);
          setTerrainDrawn((n) => n + 1);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          // The whole layer stays drawn, coarser.
          setTerrainProblem({
            name: layer.name,
            message: error instanceof Error ? error.message : String(error),
          });
        })
        .finally(end);
    }
    return () => controller.abort();
  }, [terrainView, props.terrains, props.hiddenTerrains, begin, terrainAttempt]);

  // Map layers (ADR-0022): imagery on the terrain drawn now, or on a plane; vector features.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `terrainDrawn` counts changes to the refs read.
  const drawnTerrain = useMemo(
    (): DrawnTerrain[] =>
      props.terrains.flatMap((t) => {
        const whole = terrainMeshes.current.get(t.id);
        if (whole === undefined || props.hiddenTerrains.has(t.id)) return [];
        const detail = terrainDetails.current.get(t.id);
        return [{ id: t.id, whole, ...(detail === undefined ? {} : { detail }) }];
      }),
    [props.terrains, props.hiddenTerrains, terrainDrawn],
  );
  const mapView = useMapLayerView({
    viewportRef,
    layers: props.mapLayers,
    hidden: props.hiddenMapLayers,
    terrain: drawnTerrain,
    view: terrainView,
    begin,
  });
  const { facades } = references;
  useEffect(() => {
    viewportRef.current?.showImagery([...mapView.imagery, ...facades.values()]);
  }, [mapView.imagery, facades]);
  useEffect(() => {
    if (
      identified === undefined ||
      identified.properties !== undefined ||
      identified.problem !== undefined
    ) {
      return;
    }
    const controller = new AbortController();
    const end = begin("Reading the feature's attributes");
    fetch(`/api/map-layers/${identified.layer}/features/${identified.index}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`the EPSq server answered HTTP ${response.status}.`);
        const properties = (await response.json()) as Record<string, unknown>;
        setIdentified((current) => (current === identified ? { ...current, properties } : current));
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const problem = error instanceof Error ? error.message : String(error);
        setIdentified((current) => (current === identified ? { ...current, problem } : current));
      })
      .finally(end);
    return () => controller.abort();
  }, [identified, begin]);
  // Heights side by side at a clicked point (roadmap R6 step 6).
  const [heights, setHeights] = useState<
    { at: Vec3; reading?: HeightsHere; problem?: string } | undefined
  >();
  const measuring = pointRequest?.purpose === HEIGHTS_PURPOSE;
  const readHeights = useCallback(
    (at: Vec3) => {
      setHeights({ at });
      const end = begin("Reading the heights at the point");
      void send<HeightsHere>("POST", "/heights", { point: at })
        .then((answer) =>
          setHeights((current) =>
            current?.at !== at
              ? current
              : answer.ok
                ? { at, reading: answer.data }
                : { at, problem: answer.message },
          ),
        )
        .finally(end);
    },
    [begin],
  );
  const shownSomething = load.status === "ok" || loadedAt.current !== undefined;
  const nothingShown = shownSomething ? undefined : "Nothing is shown yet";

  /** Why a creation tool cannot start; with no change set open, it offers to start one. */
  const creating = (what: string) =>
    editing.readOnly !== undefined
      ? `Read-only: ${editing.readOnly}`
      : editing.open !== undefined && !editing.canEdit
        ? `This change set is ${editing.open.changeSet.status} and can no longer change; close it to add ${what}`
        : stage === "idle"
          ? undefined
          : "A new feature is under way: add it to the change set or press Esc first";
  const startTool = (maker: Maker) => {
    setLastMade(maker);
    const start = () => {
      props.builder.start(maker);
      canvasRef.current?.focus();
    };
    if (editing.canEdit) start();
    else props.onNeedChangeSet(`A new ${makerLabel(maker)}`, start);
  };

  /** The reshaping tool under way, which the others wait for, and how to end it. */
  const reshaping =
    corrector.target !== undefined
      ? "A roof correction is under way: add it to the change set or cancel it first"
      : props.splitter.target !== undefined
        ? "A split is under way: add it to the change set or cancel it first"
        : props.merger.targets.length > 0
          ? "A merge is under way: add it to the change set or cancel it first"
          : props.opener.target !== undefined
            ? "Openings are being edited: press Done first"
            : undefined;
  /** Why a tool that works on the selected building or part cannot start. */
  const onSelected = (what: string, selectionHint = "Select one building or building part first") =>
    creating(what) ??
    reshaping ??
    (feature === undefined || feature.id !== selectedId || group.size > 0
      ? selectionHint
      : feature.provenance.terminationDate !== undefined
        ? "This is an earlier version: select the current one to change it"
        : undefined);
  const startOnSelected = (purpose: string, tool: { start: (target: RoofTarget) => void }) => {
    if (feature === undefined) return;
    const target = { id: feature.id, objectid: feature.objectid, className: feature.className };
    const start = () => {
      tool.start(target);
      canvasRef.current?.focus();
    };
    if (editing.canEdit) start();
    else props.onNeedChangeSet(purpose, start);
  };
  const startOpenings = () => {
    if (feature === undefined) return;
    const selection = { id: feature.id, objectid: feature.objectid, className: feature.className };
    const start = () => {
      props.opener.start(selection, feature.ancestors);
      canvasRef.current?.focus();
    };
    if (editing.canEdit) start();
    else props.onNeedChangeSet("Windows and doors", start);
  };
  const members = props.members;
  const mergeable =
    creating("a merge") ??
    reshaping ??
    (members.length < 2
      ? "Select two or more parts, or buildings, that touch (Shift+click)"
      : members.some((m) => m.className !== members[0]?.className)
        ? "Select features of one class"
        : members.some((m) => m.id === undefined)
          ? "Select them in the 3D view"
          : undefined);
  const startMerge = () => {
    const targets = members.flatMap((m) =>
      m.id === undefined ? [] : [{ id: m.id, objectid: m.objectid, className: m.className }],
    );
    const start = () => props.merger.start(targets);
    if (editing.canEdit) start();
    else props.onNeedChangeSet("A merge", start);
  };
  const groupable =
    creating("a group") ??
    (props.grouper.members.length > 0
      ? "A group is under way: make it or cancel it first"
      : members.length < 2
        ? "Select two or more features to group (Shift+click)"
        : undefined);
  const startGroup = () => {
    const start = () => props.grouper.start(members);
    if (editing.canEdit) start();
    else props.onNeedChangeSet("A group", start);
  };
  const pointerTool = (next: PointerMode) => () => {
    if (drawing) props.builder.cancel();
    setMode(next);
  };
  // What can be made, grouped by module; the slot shows the last one used and lists them all.
  const makers: Tool[] = MAKERS.map((maker) => {
    const face = faceOf(maker.className);
    return {
      name: `New ${makerLabel(maker)}`,
      icon: isIconName(face.icon) ? face.icon : "object",
      className: maker.className,
      group: face.module,
      key: maker.key,
      pressed:
        stage !== "idle" &&
        assembly?.target === undefined &&
        props.builder.maker.className === maker.className,
      unavailable: creating("new features"),
      run: () => startTool(maker),
    };
  });
  const slot = makers.find((m) => m.className === lastMade.className) ?? makers[0];
  const addBuildingPart: Tool = {
    name: "Add part to selected",
    icon: "building-part",
    className: BUILDING_PART_CLASS,
    group: faceOf(BUILDING_PART_CLASS).module,
    key: "j",
    unavailable:
      onSelected("a building part", "Select one building first") ??
      (feature?.className === BUILDING_CLASS ? undefined : "Select one building first"),
    run: () => startOnSelected("Add a building part", { start: props.builder.startExtension }),
  };
  const creationTools = [...makers, addBuildingPart];
  const otherCreationTools = creationTools.filter((tool) => tool.name !== slot?.name);
  const appearanceTool: Tool = {
    name: "View appearance",
    icon: "view-appearance",
    key: "d",
    run: () => setAppearanceOpen(true),
    panel: {
      open: appearanceOpen,
      close: () => setAppearanceOpen(false),
      content: <AppearanceOptions appearance={appearance} onChange={setAppearance} />,
    },
  };
  const tools: Tool[][] = [
    [
      {
        name: "Navigate · drag turns the view",
        icon: "navigate",
        key: "h",
        pressed: !drawing && mode === "navigate",
        run: pointerTool("navigate"),
      },
      {
        name: "Select · drag draws a box",
        icon: "select",
        key: "v",
        pressed: !drawing && mode === "select",
        run: pointerTool("select"),
      },
      appearanceTool,
    ],
    [
      ...(slot === undefined ? [] : [{ ...slot, more: creationTools }]),
      {
        name: "Correct the roof of the selection",
        icon: "roof",
        key: "c",
        pressed: corrector.target !== undefined,
        unavailable: onSelected("a roof correction"),
        run: () => startOnSelected("A roof correction", corrector),
      },
      {
        name: "Split the selection in two",
        icon: "split",
        key: "s",
        pressed: props.splitter.target !== undefined,
        unavailable: onSelected("a split"),
        run: () => startOnSelected("A split", props.splitter),
      },
      {
        name: "Windows and doors in the walls of the selection",
        icon: "window",
        key: "o",
        pressed: props.opener.target !== undefined,
        unavailable: onSelected("openings", "Select a building, a building part or a wall first"),
        run: startOpenings,
      },
      {
        name: "Merge the selected parts or buildings into one",
        icon: "merge",
        key: "m",
        pressed: props.merger.targets.length > 0,
        unavailable: mergeable,
        run: startMerge,
      },
      {
        name: "Group the selected features",
        icon: "group",
        key: "k",
        pressed: props.grouper.members.length > 0,
        unavailable: groupable,
        run: startGroup,
      },
      {
        name: "Import a file: Blender, GeoJSON, terrain, map data…",
        icon: "import",
        key: "i",
        unavailable: editing.readOnly === undefined ? undefined : `Read-only: ${editing.readOnly}`,
        run: props.onImport,
      },
    ],
    [
      // With openings under way, the wall is what to frame: straight on, from outside.
      props.opener.target === undefined
        ? {
            name: "Frame the selection",
            icon: "frame",
            key: "f",
            unavailable: nothingSelected && "Select a feature first",
            run: frameSelection,
          }
        : { name: "Look at the wall from outside", icon: "frame", key: "f", run: faceWall },
      {
        name: "Show the whole area",
        icon: "area",
        key: "a",
        also: ["Home"],
        unavailable: nothingShown,
        run: frameAll,
      },
      {
        name: "Top view",
        icon: "top",
        key: "t",
        unavailable: nothingShown,
        run: () => viewportRef.current?.topView(),
      },
      {
        name: "Show the shape before the change",
        icon: "compare",
        key: "y",
        pressed: outliningBefore,
        unavailable:
          replaced.size === 0
            ? "Nothing in the change set or the tool under way changes a shape yet"
            : undefined,
        run: () => setShowBefore(!outliningBefore),
      },
      {
        name: "Heights here: model, terrain and references side by side",
        icon: "heights",
        key: "z",
        pressed: measuring,
        unavailable: nothingShown ?? (drawing || cutting ? "Finish drawing first" : undefined),
        run: () => {
          if (measuring) {
            requestPoint(undefined);
            return;
          }
          requestPoint({ purpose: HEIGHTS_PURPOSE, onPoint: readHeights });
        },
      },
    ],
    [
      {
        name: "Keys and navigation",
        icon: "keys",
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
  // A part or a surface selected: Esc goes up a level before it clears the selection.
  const container =
    feature !== undefined && feature.id === selectedId && group.size === 0
      ? feature.ancestors.at(-1)
      : undefined;
  // Esc, one ladder: what has its own Esc (fields, dialogs, panels) handles it first; then the
  // keys sheet closes, then the tool under way stops, then a part or surface selected goes up
  // to what contains it, then the selection clears.
  const onEscape: Command = helpOpen
    ? { name: "Close the keys", key: "Escape", run: closeHelp }
    : pointRequest !== undefined
      ? { name: "Stop picking a point", key: "Escape", run: () => requestPoint(undefined) }
      : typed !== ""
        ? { name: "Clear the typed length", key: "Escape", run: () => setTyped("") }
        : stage !== "idle"
          ? { name: "Cancel the new feature", key: "Escape", run: props.builder.cancel }
          : corrector.target !== undefined
            ? { name: "Cancel the roof correction", key: "Escape", run: corrector.cancel }
            : props.splitter.target !== undefined
              ? { name: "Cancel the split", key: "Escape", run: props.splitter.cancel }
              : props.merger.targets.length > 0
                ? { name: "Cancel the merge", key: "Escape", run: props.merger.cancel }
                : props.opener.draft !== undefined
                  ? { name: "Leave the opening", key: "Escape", run: props.opener.discard }
                  : props.opener.target !== undefined
                    ? { name: "Close the openings tool", key: "Escape", run: props.opener.cancel }
                    : container !== undefined
                      ? {
                          name: `Select the containing ${classLabel(container.className).toLowerCase()}`,
                          key: "Escape",
                          run: () => props.onSelect(container.id),
                        }
                      : {
                          name: "Clear the selection",
                          key: "Escape",
                          unavailable: nothingSelected,
                          run: () => props.onSelect(undefined),
                        };
  const outlining = drawing && !isPointKind(props.builder.maker.kind);
  const guideCommand: Command = {
    name:
      typed === ""
        ? "Add a guide along the facade or edge at the pointer"
        : `Add a guide ${typed} m from the facade or edge at the pointer`,
    key: "p",
    run: () => {
      const added = viewportRef.current?.addGuide(typed === "" ? 0 : Number(typed)) === true;
      setTyped("");
      setGuideMissed(!added);
      if (added) setGuides((n) => n + 1);
    },
  };
  const rectangleCommand: Command[] = outlining
    ? [rectangleToggle(props.builder), guideCommand]
    : [];
  usePublishCommands("viewport", [
    ...tools.flat().map(({ more: _more, panel: _panel, ...tool }) => tool),
    ...otherCreationTools,
    ...rectangleCommand,
    north,
    onEscape,
    {
      name: "Use shaded rendering",
      run: () => setAppearance((current) => ({ ...current, rendering: "shaded" })),
    },
    {
      name: "Use fast rendering",
      run: () => setAppearance((current) => ({ ...current, rendering: "fast" })),
    },
    {
      name: appearance.grid ? "Hide the ground grid" : "Show the ground grid",
      run: () => setAppearance((current) => ({ ...current, grid: !current.grid })),
    },
    {
      name: appearance.edges ? "Hide surface edges" : "Show surface edges",
      run: () => setAppearance((current) => ({ ...current, edges: !current.edges })),
    },
  ]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping a file is a shortcut for the Import… button, which the keyboard reaches.
    <div
      className="viewport-stage"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDrop={(e) => {
        const files = [...e.dataTransfer.files];
        if (files.length === 0) return;
        e.preventDefault();
        props.onDropFile(files);
      }}
    >
      <canvas
        ref={canvasRef}
        className="viewport-canvas"
        tabIndex={0}
        aria-label={
          cutting
            ? "3D view, drawing a cut. Click outside the footprint on one side, then outside it on the other; points snap to corners and facades. Escape cancels."
            : opening
              ? props.opener.sized
                ? "3D view, placing an opening. Click where it goes on a wall; its sides, sill and head line up with the wall's ends and base and with other openings. F looks at the wall from outside, Escape stops."
                : "3D view, placing an opening. Click two opposite corners on a wall; they snap to the wall's ends and base and to other openings. F looks at the wall from outside, Escape stops."
              : drawing && isPointKind(props.builder.maker.kind)
                ? "3D view, placing. Click the ground where the new feature stands; Escape stops."
                : drawing
                  ? "3D view, drawing an outline. Click the ground to put down corners; they snap to building corners and facades. With Shift, the first edge runs along the nearest facade and each next edge keeps a right angle. Type a length and press Enter to put the next corner that far towards the pointer. X draws a rectangle: two corners give a side, then a click or a typed depth the rest. P adds a guide along the facade or edge at the pointer, or, after a typed length, parallel to it that far away; corners snap to guides and where they cross. Enter finishes, Backspace removes the last corner, Escape cancels."
                  : mode === "select"
                    ? "3D view, Select mode. Drag to draw a selection box, Shift to add to the selection; Alt+drag turns the view, right-drag or arrow keys pan, scroll zooms. Question mark lists the keys."
                    : "3D view. Drag to rotate, right-drag or arrow keys to pan, scroll to zoom. Click a feature to select it, Shift+click to add it, double-click to fly to it. Question mark lists the keys."
        }
      />
      <ViewportStatus load={load} />
      <Welcome />
      <ToolBar groups={tools} />
      {hover !== undefined && (
        <div className="hover-label" style={{ left: hover.x, top: hover.y }} aria-hidden="true">
          {classLabel(hover.feature.className)} · {hover.feature.objectid}
        </div>
      )}
      {stage !== "idle" && (
        <ToolStrip
          name={
            assembly === undefined
              ? `${props.builder.replacing ? "Reshape" : "New"} ${makerLabel(props.builder.maker)}`
              : assembly.target === undefined
                ? `${props.builder.replacing ? "Reshape" : "New"} building part`
                : "Add a building part"
          }
          builder={props.builder}
          typed={typed}
          guides={guides}
          guideMissed={guideMissed}
        />
      )}
      <div className="viewport-status-stack">
        <span className="viewport-overlay viewport-keyboard-focus" aria-hidden="true">
          Keyboard focus
        </span>
        <ActivityMonitor />
        {frameProblem?.group === group &&
          (frameProblem.retry ? (
            <div className="viewport-overlay viewport-status-action">
              <ErrorState
                what="the selection's extent"
                message={frameProblem.message}
                retry={frameSelection}
              />
            </div>
          ) : (
            <p className="viewport-overlay" role="status">
              {frameProblem.message}
            </p>
          ))}
        {pointRequest !== undefined && (
          <p className="viewport-overlay" role="status">
            {pointRequest.purpose}. <kbd className="shortcut">Esc</kbd> stops.
          </p>
        )}
        {heights !== undefined && (
          <HeightsCard
            heights={heights}
            layers={props.mapLayers}
            onClose={() => setHeights(undefined)}
          />
        )}
        {identified !== undefined && (
          <section
            className="viewport-overlay viewport-status-action viewport-card"
            aria-label="Map feature"
          >
            <header className="viewport-card-header">
              <strong>
                {props.mapLayers.find((l) => l.id === identified.layer)?.name ?? "Map layer"}
              </strong>
              <button
                type="button"
                className="icon-button"
                aria-label="Close the map feature's attributes"
                onClick={() => setIdentified(undefined)}
              >
                <Icon name="close" size={16} />
              </button>
            </header>
            {identified.problem !== undefined ? (
              <p role="alert">{identified.problem}</p>
            ) : identified.properties === undefined ? (
              <p className="muted">Reading the attributes…</p>
            ) : Object.keys(identified.properties).length === 0 ? (
              <p className="muted">The file gives this feature no attributes.</p>
            ) : (
              <dl className="sheet">
                {Object.entries(identified.properties).map(([key, value]) => (
                  <Fragment key={key}>
                    <dt>{key}</dt>
                    <dd>
                      {value === null
                        ? "—"
                        : typeof value === "object"
                          ? JSON.stringify(value)
                          : String(value)}
                    </dd>
                  </Fragment>
                ))}
              </dl>
            )}
          </section>
        )}
        {mapView.problem !== undefined && (
          <div className="viewport-overlay viewport-status-action">
            <ErrorState
              what={`the map layer “${mapView.problem.name}”`}
              message={mapView.problem.message}
              retry={mapView.retry}
            />
          </div>
        )}
        {mapView.more.length > 0 && (
          <p className="viewport-overlay" role="status">
            Not every feature of {mapView.more.join(", ")} is drawn here: come closer.
          </p>
        )}
        {terrainProblem !== undefined && (
          <div className="viewport-overlay viewport-status-action">
            <ErrorState
              what={`the terrain “${terrainProblem.name}”`}
              message={terrainProblem.message}
              retry={() => setTerrainAttempt((n) => n + 1)}
            />
          </div>
        )}
        {earlier !== undefined && "failed" in earlier && (
          <div className="viewport-overlay viewport-status-action">
            <ErrorState
              what="the earlier shape"
              message={earlier.failed}
              retry={() => setEarlierAttempt((n) => n + 1)}
            />
          </div>
        )}
        {(outliningBefore || (earlier !== undefined && "shown" in earlier && earlier.shown)) && (
          <ul className="viewport-overlay viewport-legend" aria-label="Outlined in the 3D view">
            <li>
              <span className="swatch mark-before" aria-hidden="true" />
              {outliningBefore
                ? "Outlined: the shape before the change"
                : "Outlined: this earlier version"}
            </li>
          </ul>
        )}
        {draftFailed && (
          <div className="viewport-overlay viewport-status-action">
            <ErrorState
              what="draft geometry"
              message="the server could not prepare it."
              retry={retryDrafts}
            />
          </div>
        )}
        {severities.length > 0 && (
          <ul
            className="viewport-overlay viewport-legend"
            aria-label="Open findings in the 3D view"
          >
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
      </div>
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
      {helpOpen && (
        <NavigationHelp tools={[...tools.flat(), ...otherCreationTools]} onClose={closeHelp} />
      )}
    </div>
  );
}

/** Rendering and reference overlays for the appearance tool. */
function AppearanceOptions(props: {
  readonly appearance: ViewAppearance;
  readonly onChange: (appearance: ViewAppearance) => void;
}) {
  const { appearance, onChange } = props;
  return (
    <>
      <fieldset className="view-rendering">
        <legend>Rendering</legend>
        {(["shaded", "fast"] as const).map((rendering) => (
          <label key={rendering} className="view-option">
            <input
              type="radio"
              name="view-rendering"
              checked={appearance.rendering === rendering}
              onChange={() => onChange({ ...appearance, rendering })}
            />
            {rendering === "shaded" ? "Shaded" : "Fast"}
          </label>
        ))}
      </fieldset>
      <label className="view-option">
        <input
          type="checkbox"
          checked={appearance.grid}
          onChange={(event) => onChange({ ...appearance, grid: event.target.checked })}
        />
        Ground grid
      </label>
      <label className="view-option">
        <input
          type="checkbox"
          checked={appearance.edges}
          onChange={(event) => onChange({ ...appearance, edges: event.target.checked })}
        />
        Surface edges
      </label>
    </>
  );
}

/**
 * What the tool under way needs now, where the pointer is (docs/ux/guidelines.md, "Tools
 * speak where the pointer is"): its step, the keys that help, a typed length, and problems.
 */
function ToolStrip(props: {
  readonly name: string;
  readonly builder: Builder;
  readonly typed: string;
  readonly guides: number;
  readonly guideMissed: boolean;
}) {
  const { builder, typed, guides } = props;
  const count = builder.corners.length;
  const point = isPointKind(builder.maker.kind);
  const outline = builder.maker.kind === "building" ? "footprint" : "outline";
  const hint =
    builder.stage === "shaping"
      ? `Set the ${point ? "size" : builder.maker.kind === "area" ? "height" : "heights and roof"} in the inspector · Enter adds · Esc cancels`
      : point
        ? "Click the ground where it stands · Esc stops"
        : typed !== ""
          ? builder.rectangle && count === 2
            ? `Depth ${typed} m · Enter puts the rectangle · Esc clears`
            : `Next edge ${typed} m · Enter puts the corner · P a guide that far from the facade · Esc clears`
          : builder.rectangle && count === 2
            ? "Click or type the depth on the pointer's side · X draws freely · Esc cancels"
            : count === 0
              ? "Click the first corner on the ground; it snaps to building corners and facades · Esc cancels"
              : count === 1
                ? "Shift runs along the nearest facade · type a length · Backspace removes the last · Esc cancels"
                : `Shift keeps a right angle · type a length · Enter finishes · Backspace removes the last · Esc cancels`;
  const progress =
    builder.stage === "shaping"
      ? "step 2 of 2"
      : point
        ? builder.placed > 0
          ? `${builder.placed} placed`
          : "step 1 of 2"
        : `${builder.rectangle ? "rectangular " : ""}${outline} · ${count} corner${count === 1 ? "" : "s"}${guides > 0 ? ` · ${guides} guide${guides === 1 ? "" : "s"}` : ""}`;
  const problems = props.guideMissed
    ? [...builder.problems, "No facade or drawn edge near the pointer to guide by."]
    : builder.problems;
  return (
    <section className="viewport-overlay tool-strip" aria-label={props.name}>
      <p>
        <strong>{props.name}</strong> <span className="muted">· {progress}</span>
      </p>
      <p className="muted" aria-live="polite">
        {hint}
      </p>
      {problems.length > 0 && (
        <ul className="bar-problem" role="alert">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The keys and gestures of the 3D view and its tools: the shortcut sheet where you are. */
function NavigationHelp(props: { readonly tools: readonly Tool[]; readonly onClose: () => void }) {
  const help = useHelp();
  return (
    <section id="viewport-help" className="viewport-overlay viewport-help" aria-label="Keys">
      <dl>
        <dt>Drag</dt>
        <dd>Navigate: turn around the point in the middle · Select: draw a box</dd>
        <dt>Alt+drag</dt>
        <dd>The other of the two, while Alt is held</dd>
        <dt>Right-drag, arrows</dt>
        <dd>Move across the ground</dd>
        <dt>Scroll or pinch</dt>
        <dd>Zoom towards the pointer</dd>
        <dt>Keyboard focus</dt>
        <dd>The arrow keys move the view when this label is shown</dd>
        <dt>Click · double-click</dt>
        <dd>Select a feature · and fly to it</dd>
        <dt>Shift+click, Shift+box</dt>
        <dd>Add to the selection, or take out</dd>
        <dt>
          <kbd>⌘A</kbd> / <kbd>Ctrl+A</kbd>
        </dt>
        <dd>Select every feature shown</dd>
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
        <dd>Ask EPSq</dd>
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

/** A failed area load, with its cause and a retry. */
function ViewportStatus(props: { readonly load: Load }) {
  const { load } = props;
  if (load.status !== "error") return null;
  return (
    <div className="viewport-overlay viewport-status">
      <ErrorState what="this area" message={load.message} retry={load.retry} />
    </div>
  );
}

/** What the heights tool asks a point for, said in the view while it waits. */
const HEIGHTS_PURPOSE = "Click a point to see its heights side by side";

/** Points along a terrain layer's longer side the view asks for (ADR-0021). */
const TERRAIN_SIDE = 400;
/** The least distance around what the camera looks at that a layer's detail covers (m). */
const DETAIL_RADIUS = 100;

/**
 * Cells between the points the view draws of a layer: of the whole, or of its cells within
 * `radius` metres of a point.
 */
function detailStep(layer: TerrainLayer, radius?: number): number {
  const across = (count: number, cell: number) =>
    radius === undefined ? count : Math.min(count, (2 * radius) / cell);
  const cells = Math.max(
    across(layer.columns, layer.cellWidth),
    across(layer.rows, layer.cellHeight),
  );
  return Math.max(1, Math.ceil(cells / TERRAIN_SIDE));
}

/** Viewport colours come from design tokens, like every other colour in the UI. */
function tokenColors(): ViewportColors {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return {
    background: token("--color-viewport-background"),
    ground: token("--color-viewport-ground"),
    terrain: token("--color-viewport-terrain"),
    surface: token("--color-viewport-surface"),
    roof: token("--color-viewport-roof"),
    opening: token("--color-viewport-opening"),
    edge: token("--color-viewport-edge"),
    grid: token("--color-viewport-grid"),
    hover: token("--color-viewport-hover"),
    selection: token("--color-selection"),
    error: token("--color-error"),
    warning: token("--color-warning"),
    info: token("--color-info"),
    draft: token("--color-draft"),
    before: token("--color-before"),
    reference: token("--color-viewport-reference"),
  };
}

/** The area to open on: the saved camera target, else the box around the first feature. */
async function startingArea(signal: AbortSignal): Promise<Area | undefined> {
  const saved = savedViewAt();
  if (saved !== undefined) return { kind: "near", point: saved };
  const json = async <T,>(path: string): Promise<T | undefined> => {
    try {
      const response = await fetch(`/api${path}`, { signal });
      return response.ok ? ((await response.json()) as T) : undefined;
    } catch {
      return undefined;
    }
  };
  const counts = await json<{ className: string }[]>("/features/counts");
  const className = counts?.[0]?.className;
  if (className === undefined) return undefined;
  const [first] =
    (await json<{ id: number }[]>(`/features?class=${encodeURIComponent(className)}&limit=1`)) ??
    [];
  if (first === undefined) return undefined;
  const envelope = (await json<FeatureDetail>(`/features/${first.id}`))?.envelope;
  if (envelope === undefined) return undefined;
  const cx = (envelope.min[0] + envelope.max[0]) / 2;
  const cy = (envelope.min[1] + envelope.max[1]) / 2;
  return { kind: "bbox", bbox: [cx - RADIUS, cy - RADIUS, cx + RADIUS, cy + RADIUS] };
}

function savedViewAt(): Vec3 | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "null");
    return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
      ? [value[0], value[1], value[2]]
      : undefined;
  } catch {
    return undefined;
  }
}

function savedAppearance(): ViewAppearance {
  try {
    const saved = JSON.parse(
      localStorage.getItem(APPEARANCE_KEY) ?? "null",
    ) as Partial<ViewAppearance> | null;
    return {
      rendering: saved?.rendering === "fast" ? "fast" : DEFAULT_APPEARANCE.rendering,
      grid: typeof saved?.grid === "boolean" ? saved.grid : DEFAULT_APPEARANCE.grid,
      edges: typeof saved?.edges === "boolean" ? saved.edges : DEFAULT_APPEARANCE.edges,
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** What a tool makes, in lower case: "tree or plant". */
const makerLabel = (maker: Maker) => faceOf(maker.className).label.toLowerCase();

/** Heights at a clicked point side by side, with their datums: which one is off (R6 step 6). */
function HeightsCard(props: {
  readonly heights: { readonly reading?: HeightsHere; readonly problem?: string };
  readonly layers: readonly MapLayer[];
  readonly onClose: () => void;
}) {
  const { reading, problem } = props.heights;
  const metres = (n: number) => `${n.toFixed(2)} m`;
  const offset = (n: number) => {
    // Rounded first, so that a few millimetres below read +0.00, not −0.00.
    const cm = Math.round(n * 100);
    return `${cm >= 0 ? "+" : "−"}${(Math.abs(cm) / 100).toFixed(2)} m`;
  };
  return (
    <section
      className="viewport-overlay viewport-status-action viewport-card"
      aria-label="Heights here"
    >
      <header className="viewport-card-header">
        <strong>Heights here</strong>
        <button
          type="button"
          className="icon-button"
          aria-label="Close the heights"
          onClick={props.onClose}
        >
          <Icon name="close" size={16} />
        </button>
      </header>
      {problem !== undefined ? (
        <p role="alert">{problem}</p>
      ) : reading === undefined ? (
        <p className="muted">Reading the heights…</p>
      ) : (
        <>
          <dl className="sheet">
            <dt>Model</dt>
            <dd>
              {metres(reading.at[2])}
              <span className="muted">
                {" "}
                · datum not stated (EPSG:{reading.databaseSrid} is horizontal)
              </span>
            </dd>
            {reading.terrains.map((t) => (
              <Fragment key={t.id}>
                <dt>{t.name}</dt>
                <dd>
                  {metres(t.height)} · {offset(reading.at[2] - t.height)} to the model
                  <span className="muted">
                    {" "}
                    · {t.verticalSrid === undefined ? "datum unknown" : `EPSG:${t.verticalSrid}`}
                  </span>
                </dd>
              </Fragment>
            ))}
            {reading.references.map((r) => (
              <Fragment key={r.layerId}>
                <dt>{r.name}</dt>
                <dd>
                  {metres(r.height)} · {offset(reading.at[2] - r.height)} to the model
                  <span className="muted"> · {r.distance.toFixed(1)} m away in plan</span>
                </dd>
              </Fragment>
            ))}
          </dl>
          {reading.terrains.length === 0 && reading.references.length === 0 && (
            <p className="muted">No terrain or map layer with heights lies here.</p>
          )}
          <p className="muted">
            {props.layers.some((l) => l.kind === "vector")
              ? "References are vector layers' features with heights within 3 m."
              : "Vector layers with heights would be compared here too."}{" "}
            <Term topic="heights-here">More</Term>
          </p>
        </>
      )}
    </section>
  );
}
