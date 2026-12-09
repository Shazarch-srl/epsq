import type { MeshBatch, Vec3 } from "@epsq/geometry";
import * as THREE from "three";
import { createAnnotationLines } from "./annotation-lines.ts";
import { createCameraRig, MIN_FRAME_DISTANCE } from "./camera-rig.ts";
import { CONTACT_LAYER, createContactShading } from "./contact-shading.ts";
import { createContextTiles } from "./context-tiles.ts";
import { createDrawingTool } from "./drawing-tool.ts";
import { createFeatureOutline, type OutlinedFeatures } from "./feature-outline.ts";
import { baseColorsOf, markedIn, paintDrafts, paintFeature } from "./feature-paint.ts";
import {
  type FeatureRange,
  featureIndices,
  featureRanges,
  levelOf,
  nextBehind,
  rootsOf,
  visibleIndices,
} from "./feature-ranges.ts";
import { createImageryLayers } from "./imagery-layers.ts";
import { createLocalFrame } from "./local-frame.ts";
import { createMapFeatureOverlay } from "./map-feature-overlay.ts";
import { batchCells, cornersAround, edgesAround, emptyCells } from "./plan-cells.ts";
import { createSceneBackdrop } from "./scene-backdrop.ts";
import { createShapeOutlines } from "./shape-outlines.ts";
import type { PlanPoint } from "./sketch.ts";
import { createSunPenumbra } from "./sun-penumbra.ts";
import { createTerrainLayers } from "./terrain-layers.ts";
import type {
  MarkSeverity,
  PickedFeature,
  PointerMode,
  PointerRay,
  Tool,
  ViewAppearance,
  Viewport,
  ViewportCallbacks,
  ViewportColors,
} from "./viewport.ts";
import { parsePalette } from "./viewport-palette.ts";

/** Clicks that move further than this (pixels) are drags of the camera, not picks. */
const CLICK_TOLERANCE = 4;
/** A click this soon after the selection changed is a double-click's second: it goes no deeper. */
const DOUBLE_CLICK_MS = 450;
/** Hover is looked up once the pointer rests this long: a raycast per move is wasted work. */
const HOVER_DELAY_MS = 40;
/** Edges between faces bent more than this (degrees) are drawn as lines. */
const EDGE_ANGLE = 25;
const EDGE_OPACITY = 0.45;
const DRAFT_OPACITY = 0.78;
/**
 * three.js + 3DTilesRendererJS (ADR-0009). Everything is drawn in a local frame centred on
 * the first batch's origin, so float32 positions stay precise; later batches and the tileset
 * are placed relative to it. Renders only when something changed.
 *
 * The look follows docs/ux/guidelines.md ("The 3D view"): a soft sky and sun, roofs set apart
 * from walls by orientation, crisp edges, a ground that fades into the horizon.
 */
export function createThreeViewport(
  canvas: HTMLCanvasElement,
  colors: ViewportColors,
  initialAppearance: ViewAppearance,
  callbacks: ViewportCallbacks,
): Viewport {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  // The penumbra filter reads blocker depths from the existing sun map.
  renderer.shadowMap.type = THREE.BasicShadowMap;
  let pending = 0;
  const invalidate = () => {
    if (pending === 0) pending = requestAnimationFrame(draw);
  };
  const scene = new THREE.Scene();
  const frame = createLocalFrame();
  const raycaster = new THREE.Raycaster();
  const rig = createCameraRig({
    canvas,
    frame,
    raycaster,
    invalidate,
    onMove: (distance) => backdrop.fadeFrom(distance),
    onHeading: (heading) => callbacks.onHeading(heading),
    onMoveEnd: (target, reach) => {
      callbacks.onMoveEnd(target, reach);
      drawing.refreshCursor();
    },
  });
  const { camera } = rig;
  const contactShading = createContactShading(renderer, scene, camera);
  const sunPenumbra = createSunPenumbra();
  let palette = parsePalette(colors);
  let appearance = initialAppearance;

  // Offset pushes faces back so edges drawn on them do not flicker.
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.8,
    // Measure the penumbra from the first surface hit, including thin or open shells.
    shadowSide: THREE.DoubleSide,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const edgeMaterial = new THREE.LineBasicMaterial({ transparent: true, opacity: EDGE_OPACITY });
  // Drafts: the draft colour, the selected one the selection colour. The sketch is one colour,
  // always on top so it is never lost behind walls.
  const draftMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    shadowSide: THREE.DoubleSide,
    transparent: true,
    opacity: DRAFT_OPACITY,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  contactShading.receive(material, "beveled");
  contactShading.receive(draftMaterial, "beveled");
  sunPenumbra.receive(material);
  sunPenumbra.receive(draftMaterial);
  const outlines = createShapeOutlines(scene);
  const backdrop = createSceneBackdrop({
    scene,
    renderer,
    frame,
    contactShading,
    sunPenumbra,
    palette,
    appearance,
  });
  const { ground, sun } = backdrop;
  let mesh: THREE.Mesh | undefined;
  let edges: THREE.LineSegments | undefined;
  let baseColors = new Float32Array();
  let batch: MeshBatch | undefined;
  let ranges = new Map<number, FeatureRange>();
  /** Per feature index of the batch: its top-level feature. */
  let roots: Uint32Array = new Uint32Array();
  /** Batch index of each FEATURE id, at every level. */
  let indexOf = new Map<number, number>();
  /** When the selection last changed, so a double-click's second click goes no deeper. */
  let selectedAt = 0;
  let selected: number | undefined;
  let hovered: number | undefined;
  let groupObjectids: ReadonlySet<string> = new Set();
  let group = new Set<number>();
  let mode: PointerMode = "navigate";
  let altHeld = false;
  /** Where the pointer rests over the view in the select tool, and the keys it is held with. */
  let restingAt:
    | { readonly x: number; readonly y: number; readonly deep: boolean; readonly alt: boolean }
    | undefined;
  let marks: ReadonlyMap<string, MarkSeverity> = new Map();
  let marked = new Map<number, MarkSeverity>();
  let hiddenClasses: ReadonlySet<string> = new Set();
  /** Features a draft replaces, by objectid: the draft is drawn in their place. */
  let replaced: ReadonlySet<string> = new Set();
  /** Whether the replaced features are outlined over the drafts. */
  let showingBefore = false;
  let tool: Tool = "select";
  let drafts: THREE.Mesh | undefined;
  let draftBatch: MeshBatch | undefined;
  let draftEdges: THREE.LineSegments | undefined;
  let selectedDraft: string | undefined;
  /** Corners and facades of the shown buildings and drafts by plan cell, for snapping. */
  let modelCells = emptyCells();
  let draftCells = emptyCells();
  /** Facades of the shown buildings and drafts, and vector layers' edges, near a plan point. */
  const facadesNear = (at: PlanPoint, radius: number) =>
    edgesAround([modelCells, draftCells, mapOverlay.cells], at, radius);

  /** Building corners within `radius` (m, in plan) of a local point. */
  const cornersNear = (point: THREE.Vector3, radius: number) =>
    cornersAround([modelCells, draftCells], frame.plan(point), radius);

  /** Building corners and vector layers' vertices near a local point: these snap, they do not set the foot. */
  const snapCornersNear = (point: THREE.Vector3, radius: number) => [
    ...cornersNear(point, radius),
    ...cornersAround([mapOverlay.cells], frame.plan(point), radius),
  ];
  const drawing = createDrawingTool({
    scene,
    camera,
    canvas,
    renderer,
    frame,
    raycaster,
    ground,
    palette,
    tool: () => tool,
    snapTargets: { cornersNear, snapCornersNear, facadesNear },
    occluders: () => [mesh, drafts],
    terrainMeshes: () => terrain.meshes,
    callbacks,
    invalidate,
  });
  const annotations = createAnnotationLines({ scene, frame, frameBox: rig.frameBox, invalidate });
  const terrain = createTerrainLayers({
    scene,
    frame,
    contactShading,
    sunPenumbra,
    onDrawn: () => {
      drawing.setTerrain(terrain.meshes);
      imagery.draw();
    },
  });
  const imagery = createImageryLayers({ scene, renderer, frame, terrain, invalidate });

  const mapOverlay = createMapFeatureOverlay({ scene, camera, canvas, frame, invalidate });
  // What a click would select is previewed in the selection's colour, lighter.
  const selectionOutline = createFeatureOutline({ veil: 0.55 });
  const hoverOutline = createFeatureOutline({ veil: 0.35 });
  scene.add(selectionOutline.group, hoverOutline.group);
  const contextTiles = createContextTiles({
    scene,
    camera,
    renderer,
    frame,
    invalidate,
    onLoading: (loading) => callbacks.onContextLoading?.(loading),
  });

  const applyPalette = () => {
    backdrop.setPalette(palette);
    edgeMaterial.color.copy(palette.edge);
    annotations.setPalette(palette);
    terrain.setColor(palette.terrain);
    mapOverlay.setColor(palette.reference);
    outlines.setColor(palette.before);
    drawing.setPalette(palette);
    selectionOutline.setColor(palette.selection);
    hoverOutline.setColor(palette.selection);
  };
  applyPalette();

  const applyAppearance = () => {
    backdrop.setAppearance(appearance);
    const shaded = appearance.rendering === "shaded";
    edgeMaterial.visible = appearance.edges;
    edgeMaterial.opacity = shaded ? 0.22 : EDGE_OPACITY;
  };
  applyAppearance();

  function draw(now: number) {
    pending = 0;
    rig.step(now);
    contextTiles.update();
    rig.clipToWall();
    if (rig.controls !== undefined) backdrop.fitShadows(camera, rig.controls.target);
    if (mesh !== undefined && appearance.rendering === "shaded") contactShading.update();
    renderer.render(scene, camera);
    drawing.afterRender();
  }

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (width === 0 || height === 0) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    contextTiles.resize();
    invalidate();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  /** Fix the local frame and everything that depends on "up" at the first batch. */
  const establishFrame = (origin: Vec3) => {
    frame.establish(origin);
    drawing.establish();
    rig.establish();
    applyMode();

    backdrop.establish();
    contextTiles.establish();
  };

  /** The replaced features' shape over the drafts, while asked for. */
  function drawBefore() {
    outlines.before.clear();
    if (!showingBefore || batch === undefined || mesh === undefined || replaced.size === 0) {
      return;
    }
    const indices = featureIndices(batch, replaced);
    if (indices.length > 0) outlines.before.show(batch.positions, indices, mesh.position);
  }

  /** Draw only the triangles of features not hidden by class or replaced by a draft. */
  function reindex() {
    if (batch === undefined || mesh === undefined || edges === undefined) return;
    mesh.geometry.setIndex(
      new THREE.BufferAttribute(visibleIndices(batch, hiddenClasses, replaced), 1),
    );
    drawBefore();
    showSelection();
    edges.geometry.dispose();
    edges.geometry = new THREE.EdgesGeometry(mesh.geometry, EDGE_ANGLE);
    renderer.shadowMap.needsUpdate = sun.castShadow;
    invalidate();
  }

  /** Every draft in the draft colour, the selected one in the selection colour. */
  const repaintDrafts = () => {
    const attribute = drafts?.geometry.getAttribute("color");
    if (draftBatch === undefined || !(attribute instanceof THREE.BufferAttribute)) return;
    paintDrafts(
      attribute.array as Float32Array,
      draftBatch,
      selectedDraft ?? batch?.features[indexOf.get(selected ?? 0) ?? -1]?.objectid,
      palette,
    );
    attribute.needsUpdate = true;
    invalidate();
  };

  /**
   * The selection's outline on what is drawn: the selected features and group, and the draft
   * selected or standing in for the selected feature, as `repaintDrafts` tints it.
   */
  const showSelection = () => {
    const ids = selected === undefined ? [...group] : [selected, ...group];
    const draft = selectedDraft ?? (selected === undefined ? undefined : objectidOf(selected));
    const parts = [
      drawn(ids),
      draftBatch !== undefined && drafts !== undefined && draft !== undefined
        ? { batch: draftBatch, objectids: new Set([draft]), at: drafts.position }
        : undefined,
    ];
    selectionOutline.show(parts.filter((part) => part !== undefined));
    showHover();
  };
  /** What the pointer would select, outlined unless it is the selection itself. */
  const showHover = () => {
    const part = hovered === undefined || hovered === selected ? undefined : drawn([hovered]);
    hoverOutline.show(part === undefined ? [] : [part]);
    invalidate();
  };
  const objectidOf = (id: number) => batch?.features[indexOf.get(id) ?? -1]?.objectid;
  /** Features of the model by id, as the mesh draws them: hidden classes and replaced ones out. */
  const drawn = (ids: readonly number[]): OutlinedFeatures | undefined => {
    const shown = mesh?.geometry.index?.array;
    if (batch === undefined || mesh === undefined || !(shown instanceof Uint32Array)) return;
    const objectids = new Set(ids.flatMap((id) => objectidOf(id) ?? []));
    return { batch: { ...batch, indices: shown }, objectids, at: mesh.position };
  };

  /**
   * Repaint the top-level feature that holds `featureId`, surface by surface: what is selected
   * (the feature or one it contains) in the selection tint, what the pointer would select in
   * the hover tint, findings by severity, the rest in its base colour.
   */
  const repaint = (featureId: number | undefined) => {
    const at = featureId === undefined ? undefined : indexOf.get(featureId);
    const root = at === undefined ? undefined : roots[at];
    const rootFeature = root === undefined ? undefined : batch?.features[root];
    const range = rootFeature === undefined ? undefined : ranges.get(rootFeature.id);
    const attribute = mesh?.geometry.getAttribute("color");
    if (root === undefined || batch === undefined || range === undefined) return;
    if (!(attribute instanceof THREE.BufferAttribute)) return;
    paintFeature({
      batch,
      root,
      range,
      base: baseColors,
      colors: attribute.array as Float32Array,
      highlight: { selected, group, hovered, marked },
      palette,
    });
    attribute.addUpdateRange(range.start * 3, range.count * 3);
    attribute.needsUpdate = true;
    invalidate();
  };

  /** The Earth-centred point under the canvas point: on a shown feature, else on the ground. */
  const pointAt = (clientX: number, clientY: number): Vec3 | undefined => {
    if (frame.origin === undefined) return undefined;
    const rect = canvas.getBoundingClientRect();
    raycaster.setFromCamera(
      new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      ),
      camera,
    );
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(frame.up, ground.position);
    // Drafts too: a feature shown as its preview is hidden from the model's mesh.
    const shown = [mesh, drafts, ...terrain.meshes].filter((o) => o !== undefined);
    const hit =
      raycaster.intersectObjects(shown, false)[0]?.point ??
      raycaster.ray.intersectPlane(plane, new THREE.Vector3()) ??
      undefined;
    const o = frame.origin;
    return hit === undefined ? undefined : [hit.x + o[0], hit.y + o[1], hit.z + o[2]];
  };

  /**
   * What is under a point on the canvas: a feature of the model at the level a click selects
   * there (`levelOf`), or the objectid of a draft.
   */
  const pick = (
    clientX: number,
    clientY: number,
    how: { readonly deep: boolean; readonly further: boolean },
  ): Picked | undefined => {
    aim(clientX, clientY);
    // The nearest hit wins: a draft standing in front of a building is the one clicked.
    const hits = raycaster.intersectObjects([mesh, drafts].filter((o) => o !== undefined));
    const hit = hits[0];
    const from = hit?.object === drafts ? draftBatch : batch;
    const owner = hit?.face == null ? undefined : from?.featureIndex[hit.face.a];
    const reference = selectionLevel();
    const focused =
      from === draftBatch && from !== undefined
        ? from.features.findIndex(
            (f) =>
              f.objectid ===
              (selectedDraft ?? batch?.features[indexOf.get(selected ?? 0) ?? -1]?.objectid),
          )
        : -1;
    const index =
      owner === undefined || from === undefined
        ? undefined
        : levelOf(from, owner, from === batch ? reference : focused < 0 ? undefined : focused, how);
    const feature = index === undefined ? undefined : from?.features[index];
    if (feature === undefined) return undefined;
    return from === draftBatch ? { draft: feature.objectid } : { feature };
  };
  /** What a click would select under a point, drafts aside: what hover shows. */
  const pickFeature = (clientX: number, clientY: number, deep: boolean) => {
    const picked = pick(clientX, clientY, { deep, further: true });
    return picked !== undefined && "feature" in picked ? picked.feature : undefined;
  };
  /**
   * What Alt+click selects under a point: along the line of sight, back faces included, each
   * hit at the level a click there selects (`levelOf`, one level into the selection), the one
   * `nextBehind` says; drafts aside.
   */
  const pickBehind = (clientX: number, clientY: number, deep: boolean) => {
    if (batch === undefined || mesh === undefined) return undefined;
    aim(clientX, clientY);
    // A surface seen from behind, such as a deck's underside from above, is still on the line.
    const side = material.side;
    material.side = THREE.DoubleSide;
    const hits = raycaster.intersectObject(mesh, false);
    material.side = side;
    const reference = selectionLevel();
    const along = hits.flatMap((hit) => {
      const owner = hit.face == null ? undefined : batch?.featureIndex[hit.face.a];
      return owner === undefined || batch === undefined
        ? []
        : [levelOf(batch, owner, reference, { deep, further: true })];
    });
    const index = nextBehind(along, selected === undefined ? undefined : indexOf.get(selected));
    return index === undefined ? undefined : batch.features[index];
  };
  /** Aim the raycaster along the line of sight under a canvas point. */
  const aim = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
  };
  /** Clicks pick at the level of what is selected, one feature or a group of them. */
  const selectionLevel = () =>
    selected !== undefined
      ? indexOf.get(selected)
      : [...group].flatMap((id) => indexOf.get(id) ?? []);

  const setHovered = (featureId: number | undefined) => {
    if (featureId === hovered) return;
    const previous = hovered;
    hovered = featureId;
    repaint(previous);
    repaint(hovered);
    showHover();
    if (hovered === undefined) delete canvas.dataset.hover;
    else canvas.dataset.hover = "";
  };

  /** Dragging draws a box in Select mode, or with Alt held in Navigate mode. */
  const boxing = () => tool === "select" && (mode === "select") !== altHeld;
  const applyMode = () => {
    if (rig.controls === undefined) return;
    rig.controls.mouseButtons.LEFT = boxing() ? null : THREE.MOUSE.ROTATE;
    canvas.dataset.mode = boxing() ? "select" : "navigate";
  };
  const onAlt = (event: KeyboardEvent) => {
    if (event.key !== "Alt") return;
    altHeld = event.type === "keydown";
    applyMode();
    // Alt pressed or let go with the pointer at rest changes what a click would select.
    if (tool === "select" && restingAt !== undefined) hoverAt({ ...restingAt, alt: altHeld });
  };
  const onBlur = () => {
    altHeld = false;
    applyMode();
  };
  document.addEventListener("keydown", onAlt);
  document.addEventListener("keyup", onAlt);
  window.addEventListener("blur", onBlur);
  const box = document.createElement("div");
  box.className = "select-box";
  box.hidden = true;
  canvas.parentElement?.append(box);
  /** The shown features whose middle falls inside a rectangle of the canvas (client px). */
  const featuresIn = (x0: number, y0: number, x1: number, y1: number): PickedFeature[] => {
    if (batch === undefined || mesh === undefined) return [];
    const rect = canvas.getBoundingClientRect();
    const [left, right] = [Math.min(x0, x1), Math.max(x0, x1)];
    const [top, bottom] = [Math.min(y0, y1), Math.max(y0, y1)];
    const point = new THREE.Vector3();
    return viewport.shownFeatures().filter((feature) => {
      const range = ranges.get(feature.id);
      if (range === undefined || batch === undefined || mesh === undefined) return false;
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
  };

  // A click without a drag picks; dragging moves the camera, or draws a selection box.
  let down: { x: number; y: number; box: boolean } | undefined;
  let hoverTimer: ReturnType<typeof setTimeout> | undefined;
  const onPointerDown = (event: PointerEvent) => {
    down = { x: event.clientX, y: event.clientY, box: event.button === 0 && boxing() };
  };
  const onPointerUp = (event: PointerEvent) => {
    if (down === undefined || event.button !== 0) return;
    const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
    const start = down;
    down = undefined;
    box.hidden = true;
    if (moved > CLICK_TOLERANCE) {
      if (start.box) {
        const found = featuresIn(start.x, start.y, event.clientX, event.clientY);
        callbacks.onBoxSelect(found, event.shiftKey);
      }
      return;
    }
    if (tool === "draw") {
      drawing.click({ x: event.clientX, y: event.clientY, shift: event.shiftKey });
      return;
    }
    if (tool === "point") {
      const point = snappedPointAt(event.clientX, event.clientY);
      const ray = rayAt(event.clientX, event.clientY);
      if (point !== undefined && ray !== undefined) callbacks.onPointPick?.(point, ray);
      else callbacks.onIdleClick?.();
      return;
    }
    if (tool === "hold") {
      callbacks.onIdleClick?.();
      return;
    }
    if (event.altKey) {
      const behind = pickBehind(event.clientX, event.clientY, event.metaKey || event.ctrlKey);
      if (behind !== undefined) callbacks.onPick(behind, event.shiftKey);
      return;
    }
    const picked = pick(event.clientX, event.clientY, {
      deep: event.metaKey || event.ctrlKey,
      further: performance.now() - selectedAt > DOUBLE_CLICK_MS,
    });
    const onMap =
      picked === undefined ? mapOverlay.featureAt(event.clientX, event.clientY) : undefined;
    if (onMap !== undefined && callbacks.onPickMapFeature !== undefined) {
      callbacks.onPickMapFeature(onMap.layer, onMap.index);
    } else if (picked !== undefined && "draft" in picked) callbacks.onPickDraft(picked.draft);
    else callbacks.onPick(picked?.feature, event.shiftKey);
  };
  /** The line of sight under a canvas point, Earth-centred. */
  const rayAt = (clientX: number, clientY: number): PointerRay | undefined => {
    const o = frame.origin;
    if (o === undefined) return undefined;
    const rect = canvas.getBoundingClientRect();
    raycaster.setFromCamera(
      new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      ),
      camera,
    );
    const { origin, direction } = raycaster.ray;
    return {
      origin: [origin.x + o[0], origin.y + o[1], origin.z + o[2]],
      direction: [direction.x, direction.y, direction.z],
      snap: drawing.snapTolerance(origin.clone().add(direction)),
    };
  };
  /** The point under a canvas point, at the nearest corner of the model or a map layer within SNAP_PIXELS. */
  const snappedPointAt = (clientX: number, clientY: number): Vec3 | undefined => {
    const at = pointAt(clientX, clientY);
    const o = frame.origin;
    if (at === undefined || o === undefined) return undefined;
    const hit = frame.local(at);
    const tolerance = drawing.snapTolerance(hit);
    let best = hit;
    let bestDistance = tolerance;
    for (const v of snapCornersNear(hit, tolerance)) {
      const d = v.distanceTo(hit);
      if (d < bestDistance) [best, bestDistance] = [v, d];
    }
    return [best.x + o[0], best.y + o[1], best.z + o[2]];
  };
  // With the point tool, the line of sight goes out every frame the pointer moves.
  let rayFrame = 0;
  let rayPointer: { x: number; y: number } | undefined;
  const followRay = () => {
    rayFrame = 0;
    if (rayPointer !== undefined) callbacks.onPointerRay?.(rayAt(rayPointer.x, rayPointer.y));
  };
  const onPointerMove = (event: PointerEvent) => {
    clearTimeout(hoverTimer);
    restingAt = undefined;
    if (down?.box === true && (event.buttons & 1) === 1) {
      const rect = canvas.getBoundingClientRect();
      box.hidden = false;
      box.style.left = `${Math.min(down.x, event.clientX) - rect.left}px`;
      box.style.top = `${Math.min(down.y, event.clientY) - rect.top}px`;
      box.style.width = `${Math.abs(event.clientX - down.x)}px`;
      box.style.height = `${Math.abs(event.clientY - down.y)}px`;
      return;
    }
    if (event.buttons !== 0 || event.pointerType === "touch") return;
    if (tool === "draw") {
      drawing.move({ x: event.clientX, y: event.clientY, shift: event.shiftKey });
    }
    if (tool === "point" && callbacks.onPointerRay !== undefined) {
      rayPointer = { x: event.clientX, y: event.clientY };
      if (rayFrame === 0) rayFrame = requestAnimationFrame(followRay);
    }
    hoverTimer = setTimeout(() => {
      callbacks.onPointer(
        tool === "draw" ? drawing.cursorPoint() : pointAt(event.clientX, event.clientY),
        tool === "draw",
      );
      if (tool !== "select") return;
      hoverAt({
        x: event.clientX,
        y: event.clientY,
        deep: event.metaKey || event.ctrlKey,
        alt: event.altKey,
      });
    }, HOVER_DELAY_MS);
  };
  /** Hover what a click would select where the pointer rests; with Alt, what lies behind. */
  const hoverAt = (at: NonNullable<typeof restingAt>) => {
    restingAt = at;
    const feature = at.alt ? pickBehind(at.x, at.y, at.deep) : pickFeature(at.x, at.y, at.deep);
    setHovered(feature?.id);
    const rect = canvas.getBoundingClientRect();
    callbacks.onHover(feature, { x: at.x - rect.left, y: at.y - rect.top });
  };
  const onPointerLeave = () => {
    clearTimeout(hoverTimer);
    cancelAnimationFrame(rayFrame);
    rayFrame = 0;
    rayPointer = undefined;
    callbacks.onPointerRay?.(undefined);
    callbacks.onPointer(undefined);
    callbacks.onHover(undefined, { x: 0, y: 0 });
    setHovered(undefined);
    restingAt = undefined;
    drawing.leave();
  };
  const onDoubleClick = (event: MouseEvent) => {
    if (tool !== "select") return;
    // The first click selected; fly to what it selected.
    const picked = pick(event.clientX, event.clientY, {
      deep: event.metaKey || event.ctrlKey,
      further: false,
    });
    if (picked === undefined) return;
    if ("draft" in picked) {
      callbacks.onPickDraft(picked.draft);
      viewport.frameDraft(picked.draft);
      return;
    }
    callbacks.onPick(picked.feature, false);
    frameFeature(picked.feature.id);
  };
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("dblclick", onDoubleClick);

  const frameFeature = (featureId: number): boolean => {
    const range = ranges.get(featureId);
    if (range === undefined || mesh === undefined || batch === undefined) return false;
    rig.frameRange(batch.positions, range, mesh.position);
    return true;
  };

  /** FEATURE ids of the shown features in a group of objectids. */
  const groupIds = (objectids: ReadonlySet<string>) =>
    new Set((batch?.features ?? []).filter((f) => objectids.has(f.objectid)).map((f) => f.id));

  const viewport: Viewport = {
    showFeatures(next) {
      const first = frame.origin === undefined;
      if (first) {
        establishFrame(next.origin);
        terrain.draw();
        mapOverlay.draw();
      }
      if (mesh !== undefined) {
        scene.remove(mesh);
        mesh.geometry.dispose();
      }
      if (edges !== undefined) {
        scene.remove(edges);
        edges.geometry.dispose();
      }
      batch = next;
      ranges = featureRanges(next);
      roots = rootsOf(next);
      indexOf = new Map(next.features.map((f, i) => [f.id, i]));
      hovered = undefined;
      delete canvas.dataset.hover;
      marked = markedIn(next, marks);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(next.positions, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(next.normals, 3));
      baseColors = baseColorsOf(next, frame.up, palette);
      geometry.setAttribute("color", new THREE.BufferAttribute(baseColors.slice(), 3));
      geometry.setIndex(
        new THREE.BufferAttribute(visibleIndices(next, hiddenClasses, replaced), 1),
      );
      geometry.computeBoundingSphere();
      mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.layers.enable(CONTACT_LAYER);
      mesh.position.copy(frame.local(next.origin));
      edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, EDGE_ANGLE), edgeMaterial);
      edges.position.copy(mesh.position);
      scene.add(mesh, edges);
      drawBefore();
      modelCells = batchCells(batch, mesh?.position, frame);
      for (const featureId of marked.keys()) repaint(featureId);
      repaint(selected);
      group = groupIds(groupObjectids);
      for (const featureId of group) repaint(featureId);
      showSelection();

      contextTiles.hide(
        new Set(next.features.filter((f) => f.parent === undefined).map((f) => f.objectid)),
      );
      const sphere = geometry.boundingSphere;
      if (sphere !== null) {
        const center = sphere.center.clone().add(mesh.position);
        backdrop.placeGround(next.positions, mesh.position, center);
        // Until something is framed, show the whole first area rather than the frame origin.
        if (first) rig.frameAt(center, Math.max(sphere.radius, MIN_FRAME_DISTANCE), false);
      }
      renderer.shadowMap.needsUpdate = sun.castShadow;
      drawing.refreshCursor();
      invalidate();
    },

    showContext(url) {
      contextTiles.show(url);
    },

    select(featureId) {
      const previous = selected;
      if (featureId !== previous) selectedAt = performance.now();
      selected = featureId;
      repaint(previous);
      repaint(selected);
      repaintDrafts();
      showSelection();
    },

    selectGroup(objectids) {
      const previous = group;
      groupObjectids = objectids;
      group = groupIds(objectids);
      for (const featureId of new Set([...previous, ...group])) repaint(featureId);
      showSelection();
    },

    frameGroup(objectids) {
      const ids = groupIds(objectids);
      if (ids.size === 0 || batch === undefined || mesh === undefined) return false;
      if (ids.size === 1) return frameFeature([...ids][0] ?? 0);
      const box3 = new THREE.Box3();
      const point = new THREE.Vector3();
      for (const featureId of ids) {
        const range = ranges.get(featureId);
        if (range === undefined) continue;
        for (let i = range.start * 3; i < (range.start + range.count) * 3; i += 3) {
          const p = batch.positions;
          box3.expandByPoint(point.set(p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0));
        }
      }
      box3.translate(mesh.position);
      return rig.frameBox(box3);
    },

    frameExtent(corners) {
      return rig.frameBox(new THREE.Box3().setFromPoints(corners.map(frame.local)));
    },

    faceWall(wall) {
      return rig.faceWall(wall);
    },

    shownFeatures() {
      return (batch?.features ?? [])
        .filter(
          (f) => f.parent === undefined && !hiddenClasses.has(f.className) && ranges.has(f.id),
        )
        .map(({ id, objectid, className }) => ({ id, objectid, className }));
    },

    setPointerMode(next) {
      mode = next;
      applyMode();
    },

    selectDraft(objectid) {
      selectedDraft = objectid;
      repaintDrafts();
      showSelection();
    },

    frame: frameFeature,

    frameDraft(objectid) {
      const id = draftBatch?.features.find((f) => f.objectid === objectid)?.id;
      const range =
        id === undefined || draftBatch === undefined
          ? undefined
          : featureRanges(draftBatch).get(id);
      if (range === undefined || drafts === undefined || draftBatch === undefined) return false;
      rig.frameRange(draftBatch.positions, range, drafts.position);
      return true;
    },

    mark(next) {
      marks = next;
      const previous = marked;
      marked = batch === undefined ? new Map() : markedIn(batch, marks);
      for (const featureId of new Set([...previous.keys(), ...marked.keys()])) repaint(featureId);
    },

    hideClasses(classes) {
      hiddenClasses = classes;
      reindex();
    },

    hideReplaced(objectids) {
      replaced = objectids;
      reindex();
    },

    showBefore(on) {
      showingBefore = on;
      drawBefore();
      invalidate();
    },

    showEarlier(next) {
      outlines.earlier.clear();
      if (next !== undefined && next.indices.length > 0 && frame.origin !== undefined) {
        outlines.earlier.show(next.positions, next.indices, frame.local(next.origin));
      }
      invalidate();
    },

    frameAll() {
      if (mesh === undefined) return;
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox;
      if (box !== null) rig.frameBox(box.clone().translate(mesh.position));
    },

    faceNorth() {
      rig.faceNorth();
    },

    setTool(next) {
      tool = next;
      applyMode();
      if (tool !== "select") {
        setHovered(undefined);
        canvas.dataset.tool = tool;
      } else delete canvas.dataset.tool;
      drawing.followTool();
    },

    setPartSideDrawing: drawing.setPartSideDrawing,
    previewPartSide: drawing.previewPartSide,
    choosePartSide: drawing.choosePartSide,
    putCornerAlong: drawing.putCornerAlong,
    addGuide: drawing.addGuide,

    showLoading(area) {
      annotations.showLoading(area, ground.position);
    },

    setRectangle: drawing.setRectangle,

    topView() {
      rig.topView();
    },

    showDefect(lines) {
      annotations.showDefect(lines);
    },

    showTerrain(id, batch) {
      terrain.show(id, batch);
    },

    showTerrainDetail(id, detail) {
      terrain.showDetail(id, detail);
    },

    seeThroughTerrain(ids) {
      terrain.seeThrough(ids);
    },

    showImagery(layers) {
      imagery.show(layers);
    },

    showMapFeatures(layers) {
      mapOverlay.show(layers);
      drawing.refreshCursor();
    },

    surfaceOf(objectid) {
      const feature = batch?.features.find((f) => f.objectid === objectid);
      const range = feature === undefined ? undefined : ranges.get(feature.id);
      if (batch === undefined || range === undefined || range.count === 0) return undefined;
      const { positions, normals, origin } = batch;
      const facing: [number, number, number] = [0, 0, 0];
      const corners = Array.from({ length: range.count }, (_, k): Vec3 => {
        const i = 3 * (range.start + k);
        for (const c of [0, 1, 2] as const) facing[c] += normals[i + c] ?? 0;
        return [
          (positions[i] ?? 0) + origin[0],
          (positions[i + 1] ?? 0) + origin[1],
          (positions[i + 2] ?? 0) + origin[2],
        ];
      });
      return { corners, facing };
    },

    showPlacement(lines) {
      annotations.showPlacement(lines);
    },

    showSketch: drawing.showSketch,

    showDrafts(next) {
      if (drafts !== undefined) {
        scene.remove(drafts);
        drafts.geometry.dispose();
        drafts = undefined;
        draftBatch = undefined;
      }
      if (draftEdges !== undefined) {
        scene.remove(draftEdges);
        draftEdges.geometry.dispose();
        draftEdges = undefined;
      }
      if (next !== undefined && next.indices.length > 0 && frame.origin !== undefined) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(next.positions, 3));
        geometry.setAttribute("normal", new THREE.BufferAttribute(next.normals, 3));
        geometry.setAttribute(
          "color",
          new THREE.BufferAttribute(new Float32Array(next.positions.length), 3),
        );
        geometry.setIndex(new THREE.BufferAttribute(next.indices, 1));
        geometry.computeBoundingSphere();
        drafts = new THREE.Mesh(geometry, draftMaterial);
        drafts.castShadow = true;
        drafts.receiveShadow = true;
        drafts.layers.enable(CONTACT_LAYER);
        draftBatch = next;
        drafts.position.copy(frame.local(next.origin));
        draftEdges = new THREE.LineSegments(
          new THREE.EdgesGeometry(geometry, EDGE_ANGLE),
          edgeMaterial,
        );
        draftEdges.position.copy(drafts.position);
        scene.add(drafts, draftEdges);
        repaintDrafts();
      }
      draftCells = batchCells(draftBatch, drafts?.position, frame);
      showSelection();
      renderer.shadowMap.needsUpdate = sun.castShadow;
      drawing.refreshCursor();
      invalidate();
    },

    setAppearance(next) {
      appearance = next;
      applyAppearance();
      invalidate();
    },

    setColors(next) {
      palette = parsePalette(next);
      applyPalette();
      repaintDrafts();
      if (batch !== undefined) {
        baseColors = baseColorsOf(batch, frame.up, palette);
        const attribute = mesh?.geometry.getAttribute("color");
        if (attribute instanceof THREE.BufferAttribute) {
          (attribute.array as Float32Array).set(baseColors);
          for (const featureId of marked.keys()) repaint(featureId);
          for (const featureId of group) repaint(featureId);
          repaint(selected);
          repaint(hovered);
          // Every colour changed: upload all of them, not just the ranges repaint marked.
          attribute.clearUpdateRanges();
          attribute.needsUpdate = true;
        }
      }
      invalidate();
    },

    dispose() {
      cancelAnimationFrame(pending);
      clearTimeout(hoverTimer);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("dblclick", onDoubleClick);
      document.removeEventListener("keydown", onAlt);
      document.removeEventListener("keyup", onAlt);
      window.removeEventListener("blur", onBlur);
      box.remove();
      cancelAnimationFrame(rayFrame);
      rig.dispose();
      contactShading.dispose();
      contextTiles.dispose();
      mesh?.geometry.dispose();
      edges?.geometry.dispose();
      drafts?.geometry.dispose();
      draftEdges?.geometry.dispose();
      mapOverlay.dispose();
      imagery.dispose();
      drawing.dispose();
      selectionOutline.dispose();
      hoverOutline.dispose();
      annotations.dispose();
      outlines.dispose();
      backdrop.dispose();
      for (const m of [material, edgeMaterial, draftMaterial]) {
        m.dispose();
      }
      renderer.dispose();
    },
  };
  return viewport;
}

/** What a click found: a feature of the model, or a draft by objectid. */
type Picked = { readonly feature: PickedFeature } | { readonly draft: string };
