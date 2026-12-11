import type { MeshBatch } from "@epsq/geometry";
import * as THREE from "three";
import type { FeatureRange } from "./feature-ranges.ts";
import type { PickedFeature } from "./viewport.ts";

/** The selection box drawn by a drag over the 3D view, and the features it takes in. */
export interface SelectBox {
  /** Draw the box between two client points. */
  show(x0: number, y0: number, x1: number, y1: number): void;
  hide(): void;
  /** The shown features whose middle falls inside a rectangle of the canvas (client px). */
  featuresIn(x0: number, y0: number, x1: number, y1: number): PickedFeature[];
  dispose(): void;
}

export function createSelectBox(options: {
  readonly canvas: HTMLCanvasElement;
  readonly camera: THREE.Camera;
  readonly state: () => {
    readonly batch: MeshBatch | undefined;
    readonly mesh: THREE.Mesh | undefined;
    readonly ranges: ReadonlyMap<number, FeatureRange>;
    readonly shown: readonly PickedFeature[];
  };
}): SelectBox {
  const { canvas, camera } = options;
  const box = document.createElement("div");
  box.className = "select-box";
  box.hidden = true;
  canvas.parentElement?.append(box);
  return {
    show(x0, y0, x1, y1) {
      const rect = canvas.getBoundingClientRect();
      box.hidden = false;
      box.style.left = `${Math.min(x0, x1) - rect.left}px`;
      box.style.top = `${Math.min(y0, y1) - rect.top}px`;
      box.style.width = `${Math.abs(x1 - x0)}px`;
      box.style.height = `${Math.abs(y1 - y0)}px`;
    },
    hide() {
      box.hidden = true;
    },
    featuresIn(x0, y0, x1, y1) {
      const { batch, mesh, ranges, shown } = options.state();
      if (batch === undefined || mesh === undefined) return [];
      const rect = canvas.getBoundingClientRect();
      const [left, right] = [Math.min(x0, x1), Math.max(x0, x1)];
      const [top, bottom] = [Math.min(y0, y1), Math.max(y0, y1)];
      const point = new THREE.Vector3();
      return shown.filter((feature) => {
        const range = ranges.get(feature.id);
        if (range === undefined) return false;
        const box3 = new THREE.Box3();
        for (let i = range.start * 3; i < (range.start + range.count) * 3; i += 3) {
          const p = batch.positions;
          box3.expandByPoint(point.set(p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0));
        }
        box3.getCenter(point).add(mesh.position).project(camera);
        if (point.z > 1) return false; // behind the camera
        const x = rect.left + ((point.x + 1) / 2) * rect.width;
        const y = rect.top + ((1 - point.y) / 2) * rect.height;
        return x >= left && x <= right && y >= top && y <= bottom;
      });
    },
    dispose() {
      box.remove();
    },
  };
}
