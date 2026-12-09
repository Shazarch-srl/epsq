/**
 * Corners and plan edges filed by the plan cell they lie in, so snapping a drawn corner looks
 * only at what is near it.
 */
import type { MeshBatch } from "@epsq/geometry";
import * as THREE from "three";
import type { LocalFrame } from "./local-frame.ts";
import { facadesOf, type PlanPoint, type PlanSegment } from "./sketch.ts";

/** Side of the cells (m). */
const SNAP_CELL = 10;

/** Local corners and plan edges by plan cell. */
export interface PlanCells {
  readonly corners: Map<string, THREE.Vector3[]>;
  readonly edges: Map<string, PlanSegment[]>;
}

/** Cells with nothing filed. */
export const emptyCells = (): PlanCells => ({ corners: new Map(), edges: new Map() });

/** File a local corner, at plan point `at`, under its cell. */
export function fileCorner(cells: PlanCells, at: PlanPoint, corner: THREE.Vector3): void {
  const key = cellKey(Math.floor(at[0] / SNAP_CELL), Math.floor(at[1] / SNAP_CELL));
  const cell = cells.corners.get(key);
  if (cell === undefined) cells.corners.set(key, [corner]);
  else cell.push(corner);
}

/** File a plan edge under every cell it crosses. */
export function fileEdge(cells: PlanCells, edge: PlanSegment): void {
  const [[x0, y0], [x1, y1]] = edge;
  for (
    let i = Math.floor(Math.min(x0, x1) / SNAP_CELL);
    i <= Math.floor(Math.max(x0, x1) / SNAP_CELL);
    i++
  ) {
    for (
      let j = Math.floor(Math.min(y0, y1) / SNAP_CELL);
      j <= Math.floor(Math.max(y0, y1) / SNAP_CELL);
      j++
    ) {
      const key = cellKey(i, j);
      const cell = cells.edges.get(key);
      if (cell === undefined) cells.edges.set(key, [edge]);
      else cell.push(edge);
    }
  }
}

/**
 * Every corner of a batch drawn at `offset`, and every facade: the plan line of each wall
 * triangle, told from roofs and grounds by its level normal, not by its class.
 */
export function batchCells(
  data: MeshBatch | undefined,
  offset: THREE.Vector3 | undefined,
  frame: Pick<LocalFrame, "up" | "plan">,
): PlanCells {
  const cells = emptyCells();
  if (data === undefined || offset === undefined) return cells;
  const { positions } = data;
  const vertex = (i: number) =>
    new THREE.Vector3(
      positions[3 * i] ?? 0,
      positions[3 * i + 1] ?? 0,
      positions[3 * i + 2] ?? 0,
    ).add(offset);
  for (let i = 0; i < positions.length / 3; i++) {
    const v = vertex(i);
    fileCorner(cells, frame.plan(v), v);
  }
  for (const facade of facadesOf(data, frame.up.toArray(), (i) => frame.plan(vertex(i)))) {
    fileEdge(cells, facade);
  }
  return cells;
}

/** The corners filed within `radius` (m) of plan point `at`, roughly: those in the cells around. */
export function cornersAround(
  cells: readonly PlanCells[],
  at: PlanPoint,
  radius: number,
): THREE.Vector3[] {
  const found: THREE.Vector3[] = [];
  for (const key of keysAround(at, radius)) {
    for (const { corners } of cells) found.push(...(corners.get(key) ?? []));
  }
  return found;
}

/** The edges filed within `radius` (m) of plan point `at`, roughly, each once. */
export function edgesAround(
  cells: readonly PlanCells[],
  at: PlanPoint,
  radius: number,
): PlanSegment[] {
  const found = new Set<PlanSegment>();
  for (const key of keysAround(at, radius)) {
    for (const { edges } of cells) for (const edge of edges.get(key) ?? []) found.add(edge);
  }
  return [...found];
}

const cellKey = (i: number, j: number) => `${i},${j}`;

/** Keys of the cells around the one holding `at`, as far as `radius` (m) reaches. */
function keysAround([x, y]: PlanPoint, radius: number): string[] {
  const [e, n] = [Math.floor(x / SNAP_CELL), Math.floor(y / SNAP_CELL)];
  const reach = Math.ceil(radius / SNAP_CELL);
  const keys: string[] = [];
  for (let i = e - reach; i <= e + reach; i++) {
    for (let j = n - reach; j <= n + reach; j++) keys.push(cellKey(i, j));
  }
  return keys;
}
