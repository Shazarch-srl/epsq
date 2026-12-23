/**
 * Drawing in the 3D view: the sketch's corners and edges over everything, the corner the
 * pointer would put down (on the drawing plane, snapped to corners, facades, guides and base
 * edges of building parts), guides, rectangles, and the labels that say lengths and areas.
 * The sketch itself is the caller's: corners put down are reported and come back to be shown.
 */
import type { Vec3 } from "@epsq/geometry";
import * as THREE from "three";
import type { PartContactPoint } from "../part-contact.ts";
import { createDrawingReferences } from "./drawing-references.ts";
import {
  type DrawPoint,
  drawingPlaneHit,
  FACADE_REACH,
  type SnapTargets,
  snapDrawPoint,
  targetsPast,
} from "./drawing-snap.ts";
import { createGuideOverlay, guideOcclusion } from "./guide-overlay.ts";
import type { LocalFrame } from "./local-frame.ts";
import { createPartSideOverlay, type PartSideHit } from "./part-side-overlay.ts";
import { type Guide, guideFrom, type PlanSegment, rectangleFrom, segmentNear } from "./sketch.ts";
import { placeSketchLabels, sketchLabels } from "./sketch-labels.ts";
import type { PartSideDrawing, Tool, Viewport, ViewportCallbacks } from "./viewport.ts";
import type { Palette } from "./viewport-palette.ts";

/** A drawn corner snaps to a building corner or the first corner this close, in pixels. */
const SNAP_PIXELS = 12;
const CORNER_PIXELS = 9;
/** A drawn corner sits at the foot of the buildings within this distance (m), if any. */
const LOCAL_GROUND_RADIUS = 40;

/** Where the pointer is over the canvas (client px), and whether Shift is held. */
export type DrawPointer = { readonly x: number; readonly y: number; readonly shift: boolean };

/** The `Viewport` methods the drawing tool answers, as the viewport documents them. */
type DrawingMethods = Pick<
  Viewport,
  | "setPartSideDrawing"
  | "previewPartSide"
  | "choosePartSide"
  | "putCornerAlong"
  | "putCornerOn"
  | "addGuide"
  | "setRectangle"
  | "showSketch"
>;

export interface DrawingTool extends DrawingMethods {
  /** Load the part sides offered, now that the frame is set. */
  establish(): void;
  /** Guides lie on these terrain meshes now. */
  setTerrain(meshes: readonly THREE.Mesh[]): void;
  setPalette(palette: Palette): void;
  /** Follow the tool just chosen: leaving the draw tool ends the drawing's guides and plane. */
  followTool(): void;
  /** A click without a drag at `pointer` with the draw tool. */
  click(pointer: DrawPointer): void;
  /** The pointer moved with the draw tool. */
  move(pointer: DrawPointer): void;
  /** The pointer left the view. */
  leave(): void;
  /** Look again for the corner under the pointer, at the next frame, as what it snaps to changed. */
  refreshCursor(): void;
  /** The corner the pointer would put down, Earth-centred. */
  cursorPoint(): Vec3 | undefined;
  /**
   * The corner the pointer gives on the level of `at`, for one already put down: snapped as in
   * drawing, past the outline's own corners and edges, and with Shift at a right angle to the
   * corners before it.
   */
  cornerAt(
    pointer: DrawPointer,
    at: THREE.Vector3,
    past: { readonly before: readonly THREE.Vector3[]; readonly own: readonly THREE.Vector3[] },
  ): THREE.Vector3 | undefined;
  /** How far (m) from `point` snapping reaches: a few pixels on screen, at its distance. */
  snapTolerance(point: THREE.Vector3): number;
  /** Place the labels, after a render; the preview drawn is now the one seen. */
  afterRender(): void;
  dispose(): void;
}

/** The drawing tool over `canvas`, drawing into `scene`. */
export function createDrawingTool(options: {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly frame: LocalFrame;
  /** Shared with picking: aimed along the line of sight under the pointer. */
  readonly raycaster: THREE.Raycaster;
  /** The ground under the model: drawing waits for it, and stands on it at first. */
  readonly ground: THREE.Object3D;
  readonly palette: Palette;
  readonly tool: () => Tool;
  readonly snapTargets: SnapTargets;
  /** The model's and the drafts' meshes, which hide what is behind them. */
  readonly occluders: () => readonly (THREE.Mesh | undefined)[];
  /** The terrain meshes drawn now, which hide guides behind them. */
  readonly terrainMeshes: () => readonly THREE.Mesh[];
  readonly callbacks: ViewportCallbacks;
  readonly invalidate: () => void;
}): DrawingTool {
  const { scene, camera, canvas, frame, raycaster, ground, snapTargets, callbacks } = options;
  const { invalidate } = options;
  let palette = options.palette;
  const sketchMaterial = new THREE.LineBasicMaterial({ depthTest: false, transparent: true });
  const cornerMaterial = new THREE.PointsMaterial({
    size: CORNER_PIXELS,
    sizeAttenuation: false,
    depthTest: false,
    transparent: true,
  });
  let sketch: THREE.Vector3[] = [];
  let sketchClosed = false;
  let rectangle = false;
  /** Guides made while drawing; they go when the drawing ends. */
  let guides: Guide[] = [];
  let drawingAnchor: THREE.Vector3 | undefined;
  let cursor: THREE.Vector3 | undefined;
  let guideAnchor: THREE.Vector3 | undefined;
  let visibleDraw: { pointer: DrawPointer; point: DrawPoint } | undefined;
  let previewDraw: typeof visibleDraw;
  let partSideDrawing: PartSideDrawing | undefined;
  let pendingPart: { readonly hits: readonly PartSideHit[]; active: number } | undefined;
  /** What the cursor snapped to while drawing, if anything. */
  let snapped: DrawPoint["snap"];
  let lastPartSideLabel: string | undefined;
  // While drawing, the rubber band follows every frame the pointer moves, not a rest.
  let drawFrame = 0;
  let lastPointer: DrawPointer | undefined;
  const labels = document.createElement("div");
  labels.className = "sketch-labels";
  labels.setAttribute("aria-hidden", "true");
  canvas.parentElement?.append(labels);
  const sketchLine = new THREE.Line(new THREE.BufferGeometry(), sketchMaterial);
  const sketchCorners = new THREE.Points(new THREE.BufferGeometry(), cornerMaterial);
  const drawingReferences = createDrawingReferences(options.renderer.getPixelRatio());
  const guideOverlay = createGuideOverlay(options.renderer.getPixelRatio());
  const partOverlay = createPartSideOverlay();
  const guideRay = new THREE.Raycaster();
  for (const object of [sketchLine, sketchCorners]) {
    object.renderOrder = 10;
    object.frustumCulled = false;
    scene.add(object);
  }
  scene.add(drawingReferences.group, guideOverlay.group, partOverlay.line);

  const snapTolerance = (point: THREE.Vector3) =>
    (SNAP_PIXELS *
      2 *
      camera.position.distanceTo(point) *
      Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) /
    canvas.getBoundingClientRect().height;

  /** Meet the fixed drawing plane, or estimate its height at the foot of nearby geometry. */
  const groundPoint = ({ x, y, shift }: DrawPointer): DrawPoint | undefined => {
    if (frame.origin === undefined || !ground.visible || partSideDrawing?.state === "loading")
      return undefined;
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(x - rect.left, y - rect.top);
    const size = new THREE.Vector2(rect.width, rect.height);
    camera.updateMatrixWorld();
    if (partSideDrawing?.state === "ready") {
      const hits = partOverlay.picks({
        camera,
        pointer,
        size,
        radius: SNAP_PIXELS,
        ...(partSideDrawing.first === undefined ? {} : { first: partSideDrawing.first }),
        occluded: (at) => guideOcclusion(camera, guideRay, options.occluders(), at),
      });
      const first = hits[0];
      if (first !== undefined) return { ...partCorner(first), parts: hits };
    }
    const level = drawingAnchor ?? sketch[0];
    const hit = onLevel(pointer, size, level);
    if (hit === null) return undefined;
    return snapOnPlane(hit, { pointer, size, sketch, square: shift, targets: snapTargets });
  };

  /** Where the line of sight meets the drawing plane at `level`, or the ground nearby. */
  const onLevel = (
    pointer: THREE.Vector2,
    size: THREE.Vector2,
    level: THREE.Vector3 | undefined,
  ) => {
    raycaster.setFromCamera(
      new THREE.Vector2((pointer.x / size.x) * 2 - 1, 1 - (pointer.y / size.y) * 2),
      camera,
    );
    return meetsPlane(raycaster.ray, level);
  };
  const meetsPlane = (ray: THREE.Ray, level: THREE.Vector3 | undefined) =>
    drawingPlaneHit(
      ray,
      { up: frame.up, level: level ?? ground.position },
      level === undefined
        ? { nearby: snapTargets.cornersNear, radius: LOCAL_GROUND_RADIUS }
        : undefined,
    );

  /** A point of the drawing plane, snapped to what is near it. */
  const snapOnPlane = (
    hit: THREE.Vector3,
    at: {
      readonly pointer: THREE.Vector2;
      readonly size: THREE.Vector2;
      readonly sketch: readonly THREE.Vector3[];
      readonly square: boolean;
      readonly targets: SnapTargets;
    },
  ): DrawPoint => {
    const { pointer, size, targets } = at;
    return snapDrawPoint(
      hit,
      { sketch: at.sketch, square: at.square, tolerance: snapTolerance(hit) },
      {
        corners: targets.snapCornersNear,
        facades: targets.facadesNear,
        plan: frame.plan,
        place: frame.toLocal,
        guide: () =>
          guideOverlay.snap({
            camera,
            size,
            pointer,
            radius: SNAP_PIXELS,
            occluded: (point) =>
              guideOcclusion(
                camera,
                guideRay,
                [...options.occluders(), ...options.terrainMeshes()],
                point,
              ),
            tolerance: snapTolerance,
            nearbyLines: (near, reach) => [...targets.facadesNear(near, reach), ...drawnEdges()],
          }),
      },
    );
  };

  const loadPartSideTargets = () =>
    partOverlay.setTargets(
      partSideDrawing?.state === "ready" ? partSideDrawing.targets : undefined,
      frame.local,
    );

  const partCorner = (hit: PartSideHit): DrawPoint => {
    const level = sketch.length === 0 ? undefined : drawingAnchor;
    const point = level === undefined ? hit.at : frame.toLocal(frame.plan(hit.at), level);
    return { point, snap: "edge", guide: point.distanceTo(hit.at) > 0.02 ? hit.at : undefined };
  };

  /** The edges put down so far, in plan. */
  const drawnEdges = (): PlanSegment[] =>
    sketch.slice(1).map((p, i): PlanSegment => [frame.plan(sketch[i] ?? p), frame.plan(p)]);

  /** Whether the next click gives a rectangle: two corners down in rectangle mode. */
  const onRectangleSide = () => options.tool() === "draw" && rectangle && sketch.length === 2;

  /** The other two corners of the rectangle `pointer` (or a typed `depth`) gives, if any. */
  const rectangleAt = (pointer: THREE.Vector3, depth?: number): THREE.Vector3[] | undefined => {
    const [a, b] = sketch;
    if (!onRectangleSide() || a === undefined || b === undefined) return undefined;
    const from = frame.plan(b);
    return rectangleFrom(frame.plan(a), from, frame.plan(pointer), depth)?.map(([x, y]) =>
      b
        .clone()
        .addScaledVector(frame.east, x - from[0])
        .addScaledVector(frame.north, y - from[1]),
    );
  };

  /** The corners shown while drawing: those put down, then the pointer's or its rectangle. */
  const shownCorners = (): { points: THREE.Vector3[]; closed: boolean } => {
    if (options.tool() !== "draw" || cursor === undefined) {
      return { points: sketch, closed: sketchClosed };
    }
    const rest = rectangleAt(cursor);
    if (rest !== undefined) return { points: [...sketch, ...rest], closed: true };
    return { points: onRectangleSide() ? sketch : [...sketch, cursor], closed: false };
  };

  /** Lengths beside each edge, the area inside, and the snap mark, over the canvas. */
  const placeLabels = () => {
    const shown = sketchLabels({
      tool: options.tool(),
      corners: sketch,
      ...shownCorners(),
      cursor,
      snapped,
      guideAnchor,
      parts: pendingPart === undefined ? previewDraw?.point.parts : undefined,
      plan: frame.plan,
    });
    sketchMaterial.color.copy(shown.crossing ? palette.error : palette.draft);
    if (shown.partSide !== lastPartSideLabel) {
      lastPartSideLabel = shown.partSide;
      callbacks.onPartSideLabel?.(shown.partSide);
    }
    const { clientWidth: width, clientHeight: height } = canvas;
    placeSketchLabels(labels, shown.labels, { camera, width, height });
  };

  /** The drawn corners, a line through them, and one on to the pointer. */
  const drawSketch = () => {
    const { points, closed } = shownCorners();
    const first = points[0];
    // setFromPoints cannot grow an existing buffer, so each change gets a new geometry.
    sketchLine.geometry.dispose();
    sketchLine.geometry = new THREE.BufferGeometry().setFromPoints(
      closed && first !== undefined ? [...points, first] : points,
    );
    sketchCorners.geometry.dispose();
    sketchCorners.geometry = new THREE.BufferGeometry().setFromPoints(points);
    partOverlay.show(pendingPart?.hits[pendingPart.active] ?? previewDraw?.point.parts?.[0]);
    guideOverlay.showAttachment(guideAnchor, cursor, {
      camera,
      size: new THREE.Vector2(canvas.clientWidth, canvas.clientHeight),
    });
    if (options.tool() === "draw" && cursor !== undefined) {
      const pointer = cursor;
      const at = frame.plan(pointer);
      drawingReferences.showTraces(
        {
          at,
          tolerance: snapTolerance(pointer),
          corners: (radius) => snapTargets.snapCornersNear(pointer, radius).map(frame.plan),
          edges: (radius) => snapTargets.facadesNear(at, radius),
        },
        (point) => frame.toLocal(point, pointer),
      );
    } else drawingReferences.hideTraces();
    invalidate();
  };

  const showGuides = () => {
    const coverage = guideOverlay.show(guides, drawingAnchor?.dot(frame.up), {
      east: frame.east,
      north: frame.north,
      up: frame.up,
    });
    callbacks.onGuideCoverage?.(coverage);
  };

  /** Report a corner put down, Earth-centred. */
  const putCorner = (corner: THREE.Vector3, contact?: PartContactPoint) => {
    const world = frame.earth(corner);
    if (world === undefined) return;
    if (drawingAnchor === undefined || (contact !== undefined && sketch.length === 0)) {
      setDrawingAnchor(corner, contact?.crs[2]);
      if (guides.length > 0) showGuides();
    }
    if (contact !== undefined && partSideDrawing?.state === "ready") {
      partSideDrawing = sketch.length === 0 ? { ...partSideDrawing, first: contact } : undefined;
    }
    callbacks.onDrawPoint(world, contact);
  };
  const setDrawingAnchor = (anchor: THREE.Vector3 | undefined, elevation?: number) => {
    if (drawingAnchor === anchor) return;
    drawingAnchor = anchor;
    callbacks.onDrawingPlane?.(anchor === undefined ? undefined : frame.earth(anchor), elevation);
  };
  const followCursor = () => {
    drawFrame = 0;
    if (pendingPart !== undefined) return;
    const found = lastPointer === undefined ? undefined : groundPoint(lastPointer);
    previewDraw =
      found === undefined || lastPointer === undefined
        ? undefined
        : { pointer: lastPointer, point: found };
    cursor = found?.point;
    snapped = found?.snap;
    guideAnchor = found?.guide;
    drawSketch();
  };
  const refreshCursor = () => {
    if (options.tool() === "draw" && lastPointer !== undefined && drawFrame === 0)
      drawFrame = requestAnimationFrame(followCursor);
  };
  /** Forget the pointer: no corner is under it. */
  const forgetPointer = () => {
    lastPointer = undefined;
    cursor = undefined;
    snapped = undefined;
    guideAnchor = undefined;
    visibleDraw = previewDraw = undefined;
  };
  // Shift pressed or let go with the pointer at rest still changes where the corner goes.
  const onShift = (event: KeyboardEvent) => {
    if (event.key !== "Shift" || options.tool() !== "draw" || lastPointer === undefined) return;
    lastPointer = { ...lastPointer, shift: event.type === "keydown" };
    refreshCursor();
  };
  document.addEventListener("keydown", onShift);
  document.addEventListener("keyup", onShift);

  return {
    establish: loadPartSideTargets,
    setTerrain(meshes) {
      guideOverlay.setTerrain(meshes);
      showGuides();
      refreshCursor();
    },
    setPalette(next) {
      palette = next;
      sketchMaterial.color.copy(palette.draft);
      cornerMaterial.color.copy(palette.draft);
      drawingReferences.setColor(palette.snapTarget);
      guideOverlay.setColor(palette.draft);
      partOverlay.line.material.color.copy(palette.selection);
    },
    followTool() {
      if (options.tool() !== "draw") {
        pendingPart = undefined;
        callbacks.onPartSideChoices?.(undefined);
        forgetPointer();
        guides = [];
        setDrawingAnchor(undefined);
        showGuides();
      }
      drawSketch();
    },
    click(pointer) {
      if (pendingPart !== undefined) return;
      const shown = visibleDraw;
      // If the pointer stayed put, place the preview the user actually saw.
      const target =
        shown !== undefined && sameDrawPointer(pointer, shown.pointer)
          ? shown.point
          : groundPoint(pointer);
      if (target === undefined) return;
      const { point: corner, parts } = target;
      if (parts !== undefined && parts.length > 1) {
        const rect = canvas.getBoundingClientRect();
        pendingPart = { hits: parts, active: 0 };
        callbacks.onPartSideChoices?.({
          options: parts.map(({ side }) => side),
          x: pointer.x - rect.left,
          y: pointer.y - rect.top,
        });
        drawSketch();
        return;
      }
      // On a rectangle's side, a click puts its other two corners, or none when it has no depth.
      if (onRectangleSide()) {
        rectangleAt(corner)?.forEach((point) => {
          putCorner(point);
        });
      } else putCorner(corner, parts?.[0]);
    },
    move(pointer) {
      lastPointer = pointer;
      refreshCursor();
    },
    leave() {
      forgetPointer();
      drawSketch();
    },
    refreshCursor,
    cursorPoint: () => cursor && frame.earth(cursor),
    cornerAt({ x, y, shift }, at, { before, own }) {
      const rect = canvas.getBoundingClientRect();
      const pointer = new THREE.Vector2(x - rect.left, y - rect.top);
      const size = new THREE.Vector2(rect.width, rect.height);
      const hit = onLevel(pointer, size, at);
      if (hit === null) return undefined;
      const targets = targetsPast(snapTargets, own.map(frame.plan), frame.plan);
      return snapOnPlane(hit, { pointer, size, sketch: before, square: shift, targets }).point;
    },
    snapTolerance,
    afterRender() {
      placeLabels();
      visibleDraw = previewDraw;
    },

    setPartSideDrawing(drawing) {
      partSideDrawing = drawing;
      if (frame.origin !== undefined) loadPartSideTargets();
      refreshCursor();
    },

    previewPartSide(index) {
      if (pendingPart?.hits[index] === undefined || pendingPart.active === index) return;
      pendingPart.active = index;
      drawSketch();
    },

    choosePartSide(index) {
      const hit = index === undefined ? undefined : pendingPart?.hits[index];
      pendingPart = undefined;
      callbacks.onPartSideChoices?.(undefined);
      if (hit !== undefined) putCorner(partCorner(hit).point, hit);
      refreshCursor();
      drawSketch();
    },

    putCornerAlong(distance) {
      const last = sketch.at(-1);
      if (last === undefined || cursor === undefined || !(distance > 0)) return false;
      if (onRectangleSide()) {
        const rest = rectangleAt(cursor, distance);
        rest?.forEach((point) => {
          putCorner(point);
        });
        return rest !== undefined;
      }
      const direction = cursor.clone().sub(last);
      if (direction.lengthSq() === 0) return false;
      putCorner(last.clone().addScaledVector(direction.normalize(), distance));
      return true;
    },

    putCornerOn({ origin, direction }) {
      if (frame.origin === undefined || options.tool() !== "draw") return false;
      const line = new THREE.Ray(frame.local(origin), new THREE.Vector3(...direction).normalize());
      const hit = meetsPlane(line, drawingAnchor ?? sketch[0]);
      if (hit === null) return false;
      const rest = rectangleAt(hit);
      if (onRectangleSide()) {
        rest?.forEach((point) => {
          putCorner(point);
        });
        return rest !== undefined;
      }
      putCorner(hit);
      return true;
    },

    addGuide(distance) {
      if (options.tool() !== "draw" || cursor === undefined || !(distance >= 0)) return false;
      const at = frame.plan(cursor);
      const reach = Math.max(FACADE_REACH, snapTolerance(cursor));
      const line = segmentNear(at, [...snapTargets.facadesNear(at, reach), ...drawnEdges()], reach);
      if (line === undefined) return false;
      if (drawingAnchor === undefined) setDrawingAnchor(cursor);
      guides = [...guides, guideFrom(line, at, distance)];
      showGuides();
      refreshCursor();
      drawSketch();
      return true;
    },

    setRectangle(on) {
      rectangle = on;
      drawSketch();
    },

    showSketch(points, closed = false) {
      const drawing = options.tool() === "draw";
      if (drawing && points.length === 0 && sketch.length > 0 && guides.length === 0)
        setDrawingAnchor(undefined);
      sketch = points.map(frame.local);
      sketchClosed = closed;
      visibleDraw = previewDraw = undefined;
      if (!drawing || lastPointer === undefined) drawSketch();
      else refreshCursor();
    },

    dispose() {
      document.removeEventListener("keydown", onShift);
      document.removeEventListener("keyup", onShift);
      cancelAnimationFrame(drawFrame);
      labels.remove();
      sketchLine.geometry.dispose();
      sketchCorners.geometry.dispose();
      drawingReferences.dispose();
      guideOverlay.dispose();
      partOverlay.dispose();
      sketchMaterial.dispose();
      cornerMaterial.dispose();
    },
  };
}

const sameDrawPointer = (a: DrawPointer, b: DrawPointer) =>
  a.x === b.x && a.y === b.y && a.shift === b.shift;
