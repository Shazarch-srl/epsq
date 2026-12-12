/**
 * Vector map layers in the 3D view (ADR-0022): lines and points in one colour, a little above
 * where they lie. Pick a line or point nearby, or click inside a polygon. Drawing snaps to
 * their vertices and edges as it does to those of buildings.
 */
import { signedArea, type Vec2, type Vec3 } from "@epsq/geometry";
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
  /** The nearest line or point, or smallest polygon containing the click. */
  featureAt(clientX: number, clientY: number): FeatureHit | undefined;
  setColor(color: THREE.Color): void;
  dispose(): void;
}

type FeatureHit = { layer: string; index: number };
type Pickable = FeatureHit & {
  lines: THREE.Vector3[][];
  polygonRings: readonly (readonly number[])[];
  points: THREE.Vector3[];
};

/** Whether a horizontal ray crosses this ring an odd number of times. */
function insideRing([x, y]: Vec2, ring: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1] as Vec2;
    const [bx, by] = ring[i] as Vec2;
    const crossesHeight = ay > y !== by > y;
    if (crossesHeight && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) inside = !inside;
  }
  return inside;
}

/** The distance from the click to a projected segment (or a point when both ends coincide). */
function distanceToSegment([x, y]: Vec2, p: Vec2, [qx, qy]: Vec2): number {
  const [dx, dy] = [qx - p[0], qy - p[1]];
  const t = Math.max(
    0,
    Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1)),
  );
  return Math.hypot(x - p[0] - t * dx, y - p[1] - t * dy);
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
  let pickable: Pickable[] = [];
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
        const localLines = feature.lines.map((line) => {
          const at = line.map(lift);
          at.slice(1).forEach((to, i) => {
            const from = at[i] as THREE.Vector3;
            segments.push(from, to);
            fileEdge(cells, [frame.plan(from), frame.plan(to)]);
          });
          return at;
        });
        const featureDots = feature.points.map(lift);
        dots.push(...featureDots);
        pickable.push({
          layer,
          index: feature.index,
          lines: localLines,
          polygonRings: feature.polygonRings,
          points: featureDots,
        });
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
      const screen = (v: THREE.Vector3): Vec2 | undefined => {
        const p = v.clone().project(camera);
        return p.z < -1 || p.z > 1
          ? undefined
          : ([
              ((p.x + 1) / 2) * rect.width + rect.left,
              ((1 - p.y) / 2) * rect.height + rect.top,
            ] as const);
      };
      return pickFeature([clientX, clientY], pickable, screen);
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

/** Pick on the projected outlines, including the terrain's effect on the visible rings. */
function pickFeature(
  click: Vec2,
  features: readonly Pickable[],
  screen: (v: THREE.Vector3) => Vec2 | undefined,
) {
  let nearby: FeatureHit | undefined;
  let inside: FeatureHit | undefined;
  let bestDistance = PICK_PIXELS;
  let smallest = Infinity;
  for (const { layer, index, lines, points, polygonRings } of features) {
    const projected = lines.map((line) => line.map(screen));
    const consider = (a: Vec2 | undefined, b: Vec2 | undefined) => {
      if (a === undefined || b === undefined) return;
      const d = distanceToSegment(click, a, b);
      if (d < bestDistance) [nearby, bestDistance] = [{ layer, index }, d];
    };
    for (const line of projected) {
      for (let i = 1; i < line.length; i++) consider(line[i - 1], line[i]);
    }
    for (const point of points.map(screen)) consider(point, point);
    for (const indices of polygonRings) {
      const rings = indices.map((i) => projected[i]);
      if (!rings.every((ring): ring is Vec2[] => ring?.every((p) => p !== undefined) === true))
        continue;
      const [outer, ...holes] = rings;
      if (
        outer === undefined ||
        !insideRing(click, outer) ||
        holes.some((ring) => insideRing(click, ring))
      )
        continue;
      const area = Math.abs(signedArea(outer));
      if (area < smallest) [inside, smallest] = [{ layer, index }, area];
    }
  }
  return nearby ?? inside;
}
