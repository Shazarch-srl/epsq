import type { FeatureDetail } from "@groma/core";
import { decodeMeshBatch, type Vec3 } from "@groma/geometry";
import { useCallback, useEffect, useRef, useState } from "react";
import { ErrorState } from "../states.tsx";
import { createThreeViewport } from "./three-viewport.ts";
import type { Viewport, ViewportColors } from "./viewport.ts";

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
  const [load, setLoad] = useState<Load>({ status: "idle" });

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
      if (!response.ok) throw new Error(`the Groma server answered HTTP ${response.status}.`);
      const batch = decodeMeshBatch(await response.arrayBuffer());
      viewportRef.current?.showFeatures(batch);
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

  return (
    <div className="viewport-stage">
      <canvas
        ref={canvasRef}
        className="viewport-canvas"
        tabIndex={0}
        aria-label="3D view. Drag to rotate, right-drag or arrow keys to pan, scroll to zoom. Click a building to select it."
      />
      <ViewportStatus load={load} hasSelection={selectedId !== undefined} />
    </div>
  );
}

function ViewportStatus(props: { readonly load: Load; readonly hasSelection: boolean }) {
  const { load } = props;
  switch (load.status) {
    case "idle":
      return props.hasSelection ? null : (
        <p className="viewport-overlay viewport-empty">
          Select a feature in the model tree to see it and its surroundings in 3D.
        </p>
      );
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
            : `${load.count.toLocaleString()} features in this area`}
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
    surface: token("--color-viewport-surface"),
    selection: token("--color-selection"),
  };
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
