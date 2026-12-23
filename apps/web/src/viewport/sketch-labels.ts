/**
 * What a sketch says over the canvas: the length beside each edge, the area inside, the snap
 * mark, and the base edge a part would stand on. HTML over the canvas: crisp text at any zoom.
 */
import { buildingPartSideHeight } from "@epsq/geometry";
import * as THREE from "three";
import type { PartSideHit } from "./part-side-overlay.ts";
import { crossesItself, crossesOutline, type PlanPoint, planArea } from "./sketch.ts";
import type { Tool } from "./viewport.ts";

/** A label at a local point; `kind` is its CSS classes after `sketch-label`. */
export interface SketchLabel {
  readonly text: string;
  readonly at: THREE.Vector3;
  readonly kind: string;
}

/** A length as the panels show it: metres to the centimetre. */
export const metres = (m: number) => `${m.toFixed(2)} m`;

const middle = (p: THREE.Vector3, q: THREE.Vector3) => p.clone().add(q).multiplyScalar(0.5);

/** The length beside each edge of an outline, and the area inside; `crossing` marks its last edge. */
function outlineLabels(
  points: readonly THREE.Vector3[],
  outline: {
    readonly closed: boolean;
    readonly crossing: boolean;
    readonly plan: (point: THREE.Vector3) => PlanPoint;
  },
): SketchLabel[] {
  const { closed, crossing, plan } = outline;
  const labels = points.slice(1).map((p, i): SketchLabel => {
    const q = points[i] ?? p;
    const length = metres(p.distanceTo(q));
    return crossing && i === points.length - 2
      ? { text: `${length} · crosses the outline`, at: middle(p, q), kind: "length crossing" }
      : { text: length, at: middle(p, q), kind: "length" };
  });
  const [first, last] = [points[0], points.at(-1)];
  if (closed && first !== undefined && last !== undefined) {
    const at = middle(first, last);
    labels.push({ text: metres(first.distanceTo(last)), at, kind: "length" });
  }
  if (points.length >= 3) {
    const at = points.reduce((m, p) => m.add(p), new THREE.Vector3()).divideScalar(points.length);
    labels.push({ text: `${planArea(points.map(plan)).toFixed(1)} m²`, at, kind: "area" });
  }
  return labels;
}

/**
 * The labels of the sketch as shown now; whether the edge to the cursor would cross the
 * outline; and what the base edge under the cursor is, if any.
 */
export function sketchLabels(sketch: {
  readonly tool: Tool;
  /** The corners put down. */
  readonly corners: readonly THREE.Vector3[];
  /** The corners shown: those put down, then the cursor's or its rectangle. */
  readonly points: readonly THREE.Vector3[];
  readonly closed: boolean;
  readonly cursor: THREE.Vector3 | undefined;
  /** What the cursor snapped to, as the snap mark's class says. */
  readonly snapped: string | undefined;
  readonly guideAnchor: THREE.Vector3 | undefined;
  /** Base edges under the cursor, unless one is being chosen among them. */
  readonly parts: readonly PartSideHit[] | undefined;
  readonly plan: (point: THREE.Vector3) => PlanPoint;
}): { labels: SketchLabel[]; crossing: boolean; partSide: string | undefined } {
  const { tool, corners, points, closed, cursor, plan } = sketch;
  const labels: SketchLabel[] = [];
  let partSide: string | undefined;
  // The edge to the pointer, if it would cross the outline, says so before the click; so does
  // an outline one of whose corners is being dragged, over a tool that takes no clicks.
  const crossing =
    (tool === "draw" && cursor !== undefined && crossesOutline(corners.map(plan), plan(cursor))) ||
    (tool === "hold" && closed && crossesItself(points.map(plan)));
  if (tool === "hold") labels.push(...outlineLabels(points, { closed, crossing: false, plan }));
  if (tool === "draw") {
    labels.push(...outlineLabels(points, { closed, crossing, plan }));
    if (cursor !== undefined && sketch.snapped !== undefined) {
      labels.push({ text: "", at: cursor, kind: `snap snap-${sketch.snapped}` });
    }
    if (sketch.guideAnchor !== undefined) {
      labels.push({ text: "", at: sketch.guideAnchor, kind: "guide-anchor" });
    }
    const side = sketch.parts?.[0];
    if (side !== undefined) {
      const height = buildingPartSideHeight(side.side);
      const detail =
        height === undefined
          ? `${metres(side.side.ends[0][2])} to ${metres(side.side.ends[1][2])}`
          : metres(height);
      partSide =
        (sketch.parts?.length ?? 0) > 1
          ? "Click to choose a base edge"
          : `${side.side.label} · ${detail}`;
    }
  }
  // A rectangle placed with the point tool (an opening in a wall): its width and height.
  if (tool === "point" && closed && points.length === 4) {
    for (const [p, q] of [
      [points[0], points[1]],
      [points[1], points[2]],
    ]) {
      if (p === undefined || q === undefined) continue;
      labels.push({ text: metres(p.distanceTo(q)), at: middle(p, q), kind: "length" });
    }
  }
  return { labels, crossing, partSide };
}

/** Show `labels` in `container`, one span each, where `camera` sees them on a canvas of `size`. */
export function placeSketchLabels(
  container: HTMLElement,
  labels: readonly SketchLabel[],
  view: { readonly camera: THREE.Camera; readonly width: number; readonly height: number },
): void {
  while (container.children.length > labels.length) container.lastChild?.remove();
  while (container.children.length < labels.length) {
    container.append(document.createElement("span"));
  }
  const { camera, width, height } = view;
  labels.forEach((label, i) => {
    const element = container.children[i] as HTMLElement;
    const screen = label.at.clone().project(camera);
    element.className = `sketch-label ${label.kind}`;
    element.textContent = label.text;
    element.hidden = screen.z > 1;
    element.style.translate = `${((screen.x + 1) / 2) * width}px ${((1 - screen.y) / 2) * height}px`;
  });
}
