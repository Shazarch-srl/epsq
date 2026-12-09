/**
 * Vector map layers in the 3D view (ADR-0022): lines and points in one colour, a little above
 * where they lie, picked by a click near them; drawing snaps to their vertices and edges as to
 * buildings'.
 */
import type { Vec3 } from "@epsq/geometry";
import * as THREE from "three";
import type { LocalFrame } from "./local-frame.ts";
import { emptyCells, fileCorner, fileEdge, type PlanCells } from "./plan-cells.ts";
import type { MapFeatures } from "./viewport.ts";

/** A vector layer's feature is picked by a click this close to it, in pixels. */
const PICK_PIXELS = 8;
/** Lines are drawn this far (m) above where they lie, clear of the terrain. */
const LIFT = 0.3;
/** Size of the points, in pixels: smaller than a sketch's corners. */
const POINT_PIXELS = 6.75;

export interface MapFeatureOverlay {
  /** The shown layers' vertices and edges, for snapping. */
  readonly cells: PlanCells;
  /** Show these layers' features in place of those shown. */
  show(layers: readonly MapFeatures[]): void;
  /** Draw the features given so far; they wait for the frame the model sets. */
  draw(): void;
  /** The feature nearest a client point, within a few pixels, if any. */
  featureAt(clientX: number, clientY: number): { layer: string; index: number } | undefined;
  setColor(color: THREE.Color): void;
  dispose(): void;
}

/** Vector features drawn into `scene`, seen through `camera` on `canvas`. */
export function createMapFeatureOverlay(options: {
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  readonly canvas: HTMLCanvasElement;
  readonly frame: LocalFrame;
  readonly invalidate: () => void;
}): MapFeatureOverlay {
  const { scene, camera, canvas, frame, invalidate } = options;
  const lineMaterial = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.9 });
  const pointMaterial = new THREE.PointsMaterial({
    size: POINT_PIXELS,
    sizeAttenuation: false,
    transparent: true,
  });
  const lines = new THREE.LineSegments(new THREE.BufferGeometry(), lineMaterial);
  const points = new THREE.Points(new THREE.BufferGeometry(), pointMaterial);
  for (const object of [lines, points]) {
    object.renderOrder = 5;
    object.frustumCulled = false;
  }
  let features: readonly MapFeatures[] = [];
  /** Shown segments and points (local), each with its layer and feature, to pick. */
  let pickable: { layer: string; index: number; points: THREE.Vector3[]; segments: boolean }[] = [];
  let cells = emptyCells();

  const draw = () => {
    for (const object of [lines, points]) {
      object.geometry.dispose();
      object.geometry = new THREE.BufferGeometry();
    }
    pickable = [];
    cells = emptyCells();
    if (frame.origin === undefined) return;
    if (lines.parent === null) scene.add(lines, points);
    const lift = (p: Vec3) => frame.local(p).addScaledVector(frame.up, LIFT);
    const segments: THREE.Vector3[] = [];
    const dots: THREE.Vector3[] = [];
    for (const { layer, features: shown } of features) {
      for (const feature of shown) {
        for (const line of feature.lines) {
          const at = line.map(lift);
          at.slice(1).forEach((to, i) => {
            const from = at[i] as THREE.Vector3;
            segments.push(from, to);
            fileEdge(cells, [frame.plan(from), frame.plan(to)]);
          });
          pickable.push({ layer, index: feature.index, points: at, segments: true });
        }
        const featureDots = feature.points.map(lift);
        dots.push(...featureDots);
        if (featureDots.length > 0) {
          pickable.push({ layer, index: feature.index, points: featureDots, segments: false });
        }
        for (const v of [...feature.vertices, ...feature.points].map(lift)) {
          fileCorner(cells, frame.plan(v), v);
        }
      }
    }
    lines.geometry.setFromPoints(segments);
    points.geometry.setFromPoints(dots);
    invalidate();
  };

  return {
    get cells() {
      return cells;
    },
    show(layers) {
      features = layers;
      draw();
    },
    draw,
    featureAt(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const screen = (v: THREE.Vector3) => {
        const p = v.clone().project(camera);
        return p.z > 1
          ? undefined
          : ([
              ((p.x + 1) / 2) * rect.width + rect.left,
              ((1 - p.y) / 2) * rect.height + rect.top,
            ] as const);
      };
      let best: { layer: string; index: number } | undefined;
      let bestDistance = PICK_PIXELS;
      for (const item of pickable) {
        const at = item.points.map(screen);
        at.forEach((p, i) => {
          if (p === undefined) return;
          const q = item.segments ? at[i + 1] : p;
          if (q === undefined) return;
          const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
          const t = Math.max(
            0,
            Math.min(1, ((clientX - p[0]) * dx + (clientY - p[1]) * dy) / (dx * dx + dy * dy || 1)),
          );
          const d = Math.hypot(clientX - p[0] - t * dx, clientY - p[1] - t * dy);
          if (d < bestDistance)
            [best, bestDistance] = [{ layer: item.layer, index: item.index }, d];
        });
      }
      return best;
    },
    setColor(color) {
      lineMaterial.color.copy(color);
      pointMaterial.color.copy(color);
    },
    dispose() {
      lines.geometry.dispose();
      points.geometry.dispose();
    },
  };
}
