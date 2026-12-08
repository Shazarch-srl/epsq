import * as THREE from "three";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { drawingDashMaterial } from "./drawing-references.ts";
import { GUIDE_REACH, type GuideTerrain, guideProfile } from "./guide-profile.ts";
import { type Guide, type PlanPoint, type PlanSegment, snapToGuides } from "./sketch.ts";

import type { GuideCoverage } from "./viewport.ts";

interface Frame {
  readonly east: THREE.Vector3;
  readonly north: THREE.Vector3;
  readonly up: THREE.Vector3;
}

interface Projection {
  readonly camera: THREE.PerspectiveCamera;
  readonly size: THREE.Vector2;
}

interface View extends Projection {
  readonly pointer: THREE.Vector2;
  readonly radius: number;
  readonly occluded: (point: THREE.Vector3) => boolean;
}

interface SnapView extends View {
  readonly nearbyLines: (point: PlanPoint, radius: number) => PlanSegment[];
  readonly tolerance: (point: THREE.Vector3) => number;
}

/** Test the depth of a draped point against the opaque meshes in the viewport. */
export function guideOcclusion(
  camera: THREE.PerspectiveCamera,
  ray: THREE.Raycaster,
  meshes: readonly (THREE.Mesh | undefined)[],
  point: THREE.Vector3,
): boolean {
  const direction = point.clone().sub(camera.position);
  const distance = direction.length();
  ray.set(camera.position, direction.normalize());
  ray.near = camera.near / direction.dot(camera.getWorldDirection(new THREE.Vector3()));
  ray.far = distance - 0.02;
  const occluders = meshes.filter(
    (mesh): mesh is THREE.Mesh =>
      mesh !== undefined && mesh.material instanceof THREE.Material && mesh.material.depthWrite,
  );
  return ray.intersectObjects(occluders, false).length > 0;
}

interface GuideSegment {
  readonly guide: Guide;
  readonly start: THREE.Vector3;
  readonly end: THREE.Vector3;
  readonly range: readonly [number, number];
  readonly draped: boolean;
}

/** The visible place the guide was picked, and its location in the guide's metre axis. */
interface GuideHit {
  readonly segment: GuideSegment;
  readonly at: THREE.Vector3;
  readonly along: number;
}

// Keep the line clear of both the terrain and imagery drawn across the same triangles.
const TERRAIN_LIFT = 0.06;

/** Draw, pick and update guides using the same spans on the terrain and drawing plane. */
export function createGuideOverlay(pixelRatio: number) {
  const ground = guideLine(pixelRatio, 0.95);
  ground.material.depthTest = true;
  const plane = guideLine(pixelRatio, 0.7);
  const attachment = guideLine(pixelRatio, 0.65);
  const group = new THREE.Group().add(ground, plane, attachment);
  let terrain: readonly THREE.Mesh[] = [];
  let projectedTerrain: GuideTerrain[] | undefined;
  const profiles = new Map<Guide, ReturnType<typeof guideProfile>>();
  let shown: readonly Guide[] | undefined;
  let height: number | undefined;
  let segments: GuideSegment[] = [];
  let coverage: GuideCoverage | undefined;

  return {
    group,
    setColor(color: THREE.Color) {
      for (const line of [ground, plane, attachment]) line.material.color.copy(color);
    },
    setTerrain(meshes: readonly THREE.Mesh[]) {
      terrain = [...meshes];
      projectedTerrain = undefined;
      profiles.clear();
      shown = undefined;
    },
    show(guides: readonly Guide[], level: number | undefined, frame: Frame) {
      if (guides === shown && level === height) return coverage;
      shown = guides;
      height = level;
      if (guides.length === 0) profiles.clear();
      let terrainInFrame: readonly GuideTerrain[] = [];
      if (guides.length > 0 && level !== undefined) {
        projectedTerrain ??= terrain.map((mesh) => project(mesh, frame));
        terrainInFrame = projectedTerrain;
      }
      segments =
        level === undefined
          ? []
          : guides.flatMap((guide) => {
              const profile = profiles.get(guide) ?? guideProfile(guide, terrainInFrame);
              profiles.set(guide, profile);
              return profile.map((span): GuideSegment => {
                if ("plane" in span) {
                  return guideSegment(guide, span.plane, [level, level], frame, false);
                }
                const { start, end } = span.terrain;
                return guideSegment(
                  guide,
                  [start.at, end.at],
                  [start.height + TERRAIN_LIFT, end.height + TERRAIN_LIFT],
                  frame,
                  true,
                );
              });
            });
      setSegments(
        ground,
        segments.filter((segment) => segment.draped),
      );
      setSegments(
        plane,
        segments.filter((segment) => !segment.draped),
      );
      coverage = ground.visible
        ? plane.visible
          ? "mixed"
          : "terrain"
        : plane.visible
          ? "plane"
          : undefined;
      return coverage;
    },
    snap(view: SnapView) {
      const hit = nearestGuide(segments, view);
      if (hit === undefined) return undefined;
      const { guide } = hit.segment;
      const [x, y] = guide.through;
      const [u, v] = guide.along;
      const at: PlanPoint = [x + u * hit.along, y + v * hit.along];
      const radius = view.tolerance(hit.at);
      const neighbours = (shown ?? []).filter((line) => line !== guide).map(guideExtent);
      const crossing = snapToGuides(
        at,
        [guide],
        [...neighbours, ...view.nearbyLines(at, radius)],
        radius,
      );
      const onCrossing =
        crossing?.kind === "crossing"
          ? visibleCrossing(segments, guide, crossing.point, view)
          : undefined;
      const target = onCrossing ?? hit;
      return { at: target.at, draped: target.segment.draped, crossing: onCrossing !== undefined };
    },
    showAttachment(
      origin: THREE.Vector3 | undefined,
      target: THREE.Vector3 | undefined,
      view: Projection,
    ) {
      const a = origin === undefined ? undefined : screenPoint(origin, view);
      const b = target === undefined ? undefined : screenPoint(target, view);
      setSegments(
        attachment,
        origin !== undefined &&
          target !== undefined &&
          a !== undefined &&
          b !== undefined &&
          a.distanceTo(b) >= 8
          ? [{ start: origin, end: target }]
          : [],
      );
    },
    dispose() {
      for (const line of [ground, plane, attachment]) {
        line.geometry.dispose();
        line.material.dispose();
      }
    },
  };
}

function nearestGuide(segments: readonly GuideSegment[], view: View): GuideHit | undefined {
  const hits = segments.flatMap((segment) => {
    const hit = screenHit(segment, view);
    return hit !== undefined && hit.distance < view.radius ? [{ ...hit, segment }] : [];
  });
  hits.sort((a, b) => a.distance - b.distance);
  return hits.find((hit) => !hit.segment.draped || !view.occluded(hit.at));
}

function guideExtent({ through: [x, y], along: [u, v] }: Guide): PlanSegment {
  return [
    [x - u * GUIDE_REACH, y - v * GUIDE_REACH],
    [x + u * GUIDE_REACH, y + v * GUIDE_REACH],
  ];
}

function visibleCrossing(
  segments: readonly GuideSegment[],
  guide: Guide,
  [x, y]: PlanPoint,
  view: View,
): GuideHit | undefined {
  const along = (x - guide.through[0]) * guide.along[0] + (y - guide.through[1]) * guide.along[1];
  for (const segment of segments) {
    if (segment.guide !== guide || along < segment.range[0] || along > segment.range[1]) continue;
    const at = pointOn(segment, along);
    const screen = screenPoint(at, view);
    if (screen === undefined || screen.distanceTo(view.pointer) > view.radius) continue;
    if (!segment.draped || !view.occluded(at)) return { segment, at, along };
  }
  return undefined;
}

function guideLine(pixelRatio: number, opacity: number): LineSegments2 {
  const material = drawingDashMaterial(pixelRatio);
  material.opacity = opacity;
  const line = new LineSegments2(new LineSegmentsGeometry(), material);
  line.renderOrder = 9;
  line.frustumCulled = false;
  line.visible = false;
  return line;
}

function setSegments(
  line: LineSegments2,
  segments: readonly Pick<GuideSegment, "start" | "end">[],
): void {
  line.visible = segments.length > 0;
  if (!line.visible) return;
  line.geometry.dispose();
  line.geometry = new LineSegmentsGeometry().setPositions(
    segments.flatMap(({ start, end }) => [...start.toArray(), ...end.toArray()]),
  );
}

function project(mesh: THREE.Mesh, { east, north, up }: Frame): GuideTerrain {
  const vertices = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.index;
  if (index === null) throw new Error("Displayed terrain needs an index");
  const positions = new Float64Array(vertices.count * 3);
  const point = new THREE.Vector3();
  for (let i = 0; i < vertices.count; i++) {
    point.fromBufferAttribute(vertices, i).add(mesh.position);
    positions.set([point.dot(east), point.dot(north), point.dot(up)], i * 3);
  }
  return { positions, indices: index.array };
}

function guideSegment(
  guide: Guide,
  range: readonly [number, number],
  heights: readonly [number, number],
  { east, north, up }: Frame,
  draped: boolean,
): GuideSegment {
  const {
    through: [x, y],
    along: [u, v],
  } = guide;
  const at = (t: number, height: number) =>
    east
      .clone()
      .multiplyScalar(x + u * t)
      .addScaledVector(north, y + v * t)
      .addScaledVector(up, height);
  return { guide, start: at(range[0], heights[0]), end: at(range[1], heights[1]), range, draped };
}

function pointOn(segment: GuideSegment, along: number): THREE.Vector3 {
  const [a, b] = segment.range;
  return segment.start.clone().lerp(segment.end, (along - a) / (b - a));
}

function asScreen(clip: THREE.Vector4, size: THREE.Vector2): THREE.Vector2 {
  return new THREE.Vector2(
    ((clip.x / clip.w + 1) * size.x) / 2,
    ((1 - clip.y / clip.w) * size.y) / 2,
  );
}

function screenPoint(
  point: THREE.Vector3,
  { camera, size }: Projection,
): THREE.Vector2 | undefined {
  const clip = new THREE.Vector4(...point.toArray(), 1)
    .applyMatrix4(camera.matrixWorldInverse)
    .applyMatrix4(camera.projectionMatrix);
  return clip.z < -clip.w || clip.z > clip.w ? undefined : asScreen(clip, size);
}

/** Find the screen-space foot and recover its world position with perspective correction. */
function screenHit(segment: GuideSegment, { camera, size, pointer }: View) {
  const a = segment.start.clone().applyMatrix4(camera.matrixWorldInverse);
  const b = segment.end.clone().applyMatrix4(camera.matrixWorldInverse);
  const range = visibleRange(-a.z, -b.z, camera.near, camera.far);
  if (range === undefined) return undefined;
  const clip = (t: number) =>
    new THREE.Vector4(...a.clone().lerp(b, t).toArray(), 1).applyMatrix4(camera.projectionMatrix);
  const [start, end] = range.map(clip);
  if (start === undefined || end === undefined) throw new Error("Missing guide segment endpoint");
  const p = asScreen(start, size);
  const q = asScreen(end, size).sub(p);
  const t = THREE.MathUtils.clamp(pointer.clone().sub(p).dot(q) / (q.lengthSq() || 1), 0, 1);
  const u = (t * start.w) / ((1 - t) * end.w + t * start.w);
  const f = THREE.MathUtils.lerp(range[0], range[1], u);
  return {
    at: segment.start.clone().lerp(segment.end, f),
    along: THREE.MathUtils.lerp(segment.range[0], segment.range[1], f),
    distance: p.addScaledVector(q, t).distanceTo(pointer),
  };
}

function visibleRange(
  a: number,
  b: number,
  near: number,
  far: number,
): [number, number] | undefined {
  if (Math.max(a, b) < near || Math.min(a, b) > far) return undefined;
  const t = (depth: number) => (depth - a) / (b - a);
  return [a < near ? t(near) : a > far ? t(far) : 0, b < near ? t(near) : b > far ? t(far) : 1];
}
