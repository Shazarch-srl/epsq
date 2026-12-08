/**
 * Terrain layers in the 3D view (ADR-0021): each shown layer's whole mesh, loaded once and kept
 * while hidden, and close up its cells around what the camera looks at, finer than the whole.
 * The last detail stays until the next is there.
 */
import { decodeMeshBatch, distance, type MeshBatch, type Vec3 } from "@epsq/geometry";
import { useEffect, useMemo, useRef, useState } from "react";
import { getBytes } from "../api.ts";
import type { TerrainLayer } from "../api-types.ts";
import type { DrawnTerrain } from "./map-view.ts";
import type { TerrainDetail, Viewport } from "./viewport.ts";

/** Points along a terrain layer's longer side the view asks for (ADR-0021). */
const TERRAIN_SIDE = 400;
/** The least distance around what the camera looks at that a layer's detail covers (m). */
const DETAIL_RADIUS = 100;

export interface TerrainProblem {
  readonly name: string;
  readonly message: string;
}

/**
 * Draw the shown terrain layers, whole and close up around `view`; answers what the view draws
 * of them now (map imagery lies on it), what went wrong, if anything, and a retry.
 */
export function useTerrainView(args: {
  readonly viewportRef: { readonly current: Viewport | undefined };
  readonly terrains: readonly TerrainLayer[];
  readonly hidden: ReadonlySet<string>;
  readonly view: { readonly target: Vec3; readonly reach: number } | undefined;
  readonly begin: (activity: string) => () => void;
}): {
  readonly drawn: readonly DrawnTerrain[];
  readonly problem: TerrainProblem | undefined;
  readonly retry: () => void;
} {
  const { viewportRef, terrains, hidden, view, begin } = args;
  const meshes = useRef(new Map<string, MeshBatch>());
  const details = useRef(new Map<string, TerrainDetail>());
  /** Counts what the view draws of the terrain changing: the refs above are read with it. */
  const [changes, setChanges] = useState(0);
  const [problem, setProblem] = useState<TerrainProblem>();
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry loads them again.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === undefined) return;
    const shown = terrains.filter((t) => !hidden.has(t.id));
    for (const id of meshes.current.keys()) {
      if (!shown.some((t) => t.id === id)) viewport.showTerrain(id, undefined);
    }
    setChanges((n) => n + 1);
    setProblem(undefined);
    const controller = new AbortController();
    for (const layer of shown) {
      const cached = meshes.current.get(layer.id);
      if (cached !== undefined) {
        viewport.showTerrain(layer.id, cached);
        continue;
      }
      const end = begin(`Loading the terrain “${layer.name}”`);
      void getBytes(`/terrains/${layer.id}/mesh?side=${TERRAIN_SIDE}`, controller.signal)
        .then((read) => {
          if (controller.signal.aborted) return;
          if (!read.ok) return setProblem({ name: layer.name, message: read.message });
          const batch = decodeMeshBatch(read.data);
          meshes.current.set(layer.id, batch);
          viewport.showTerrain(layer.id, batch);
          setChanges((n) => n + 1);
        })
        .finally(end);
    }
    return () => controller.abort();
  }, [terrains, hidden, begin, attempt]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry loads them again.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === undefined || view === undefined) return;
    const { target } = view;
    const radius = Math.max(DETAIL_RADIUS, view.reach);
    const controller = new AbortController();
    for (const id of [...details.current.keys()]) {
      const layer = terrains.find((t) => t.id === id);
      const finer = layer !== undefined && detailStep(layer, radius) < detailStep(layer);
      if (finer && !hidden.has(id)) continue;
      details.current.delete(id);
      viewport.showTerrainDetail(id, undefined);
      setChanges((n) => n + 1);
    }
    for (const layer of terrains) {
      if (hidden.has(layer.id)) continue;
      const step = detailStep(layer, radius);
      if (step >= detailStep(layer)) continue;
      const current = details.current.get(layer.id);
      if (
        current !== undefined &&
        distance(current.centre, target) < current.radius / 3 &&
        detailStep(layer, current.radius) === step
      ) {
        continue;
      }
      const end = begin(`Loading the terrain “${layer.name}” close up`);
      const near = `near=${target.join(",")}&radius=${Math.round(radius)}`;
      void getBytes(`/terrains/${layer.id}/mesh?side=${TERRAIN_SIDE}&${near}`, controller.signal)
        .then((read) => {
          if (controller.signal.aborted) return;
          // The whole layer stays drawn, coarser.
          if (!read.ok) return setProblem({ name: layer.name, message: read.message });
          const detail = { batch: decodeMeshBatch(read.data), centre: target, radius };
          details.current.set(layer.id, detail);
          viewport.showTerrainDetail(layer.id, detail);
          setChanges((n) => n + 1);
        })
        .finally(end);
    }
    return () => controller.abort();
  }, [view, terrains, hidden, begin, attempt]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `changes` counts changes to the refs read.
  const drawn = useMemo(
    (): DrawnTerrain[] =>
      terrains.flatMap((t) => {
        const whole = meshes.current.get(t.id);
        if (whole === undefined || hidden.has(t.id)) return [];
        const detail = details.current.get(t.id);
        return [{ id: t.id, whole, ...(detail === undefined ? {} : { detail }) }];
      }),
    [terrains, hidden, changes],
  );
  return { drawn, problem, retry: () => setAttempt((n) => n + 1) };
}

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
