import { buildingPartSideHeight, type MeshBatch, type Vec3 } from "@epsq/geometry";
import { faceOf } from "@epsq/schema";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { PartContactPoint } from "../part-contact.ts";
import { CONTACT_LAYER, createContactShading } from "./contact-shading.ts";
import { createContextTiles } from "./context-tiles.ts";
import { createDrawingReferences } from "./drawing-references.ts";
import {
  type DrawPoint,
  drawingPlaneHit,
  FACADE_REACH,
  type Snap,
  snapDrawPoint,
} from "./drawing-snap.ts";
import { createFeatureOutline, type OutlinedFeatures, trianglesOf } from "./feature-outline.ts";
import {
  type FeatureRange,
  featureIndices,
  featureRanges,
  levelOf,
  nextBehind,
  rootsOf,
  visibleIndices,
} from "./feature-ranges.ts";
import { createGuideOverlay, guideOcclusion } from "./guide-overlay.ts";
import { createImageryLayers } from "./imagery-layers.ts";
import { createLocalFrame } from "./local-frame.ts";
import { createMapFeatureOverlay } from "./map-feature-overlay.ts";
import { createPartSideOverlay, type PartSideHit } from "./part-side-overlay.ts";
import { batchCells, cornersAround, edgesAround, emptyCells } from "./plan-cells.ts";
import { createSceneBackdrop } from "./scene-backdrop.ts";
import {
  crossesOutline,
  type Guide,
  guideFrom,
  type PlanPoint,
  type PlanSegment,
  planArea,
  rectangleFrom,
  segmentNear,
} from "./sketch.ts";
import { createSunPenumbra } from "./sun-penumbra.ts";
import { createTerrainLayers } from "./terrain-layers.ts";
import type {
  MarkSeverity,
  PartSideDrawing,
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

const MIN_FRAME_DISTANCE = 60;
const MAX_DISTANCE = 4000;
/** Clicks that move further than this (pixels) are drags of the camera, not picks. */
const CLICK_TOLERANCE = 4;
/** A click this soon after the selection changed is a double-click's second: it goes no deeper. */
const DOUBLE_CLICK_MS = 450;
/** The camera counts as stopped after this long without changes. */
const SETTLE_MS = 300;
/** Hover is looked up once the pointer rests this long: a raycast per move is wasted work. */
const HOVER_DELAY_MS = 40;
const FLY_MS = 550;
/** Edges between faces bent more than this (degrees) are drawn as lines. */
const EDGE_ANGLE = 25;
const EDGE_OPACITY = 0.45;
/** How much of a marked feature's colour is its severity colour; the rest stays shaded form. */
const MARK_MIX = 0.7;
/** How far selection and hover tint a feature: enough to see, not enough to hide its form. */
const SELECT_MIX = 0.75;
const HOVER_MIX = 0.4;
/** Hover inside the selection deepens its tint, so what is pointed at still reads as selected. */
const HOVER_SELECTED_MIX = 0.95;
/** Faces whose normal is closer to up than this read as roofs; it is a look, not a class. */
const ROOF_COSINE = 0.35;
/** Pitch of the camera when it frames something: high enough to see roofs and walls. */
const FRAME_PITCH = Math.atan2(0.6, 0.8);
/** A drawn corner snaps to a building corner or the first corner this close, in pixels. */
const SNAP_PIXELS = 12;
/** The camera's near plane (m), but when it looks at a wall straight on. */
const NEAR = 1;
/** Looking within this of straight at a faced wall (cos 20°) cuts away what stands before it. */
const FACING_COS = Math.cos((20 * Math.PI) / 180);
/** How far (m) in front of a faced wall the cut runs, to keep what sticks out of it. */
const FACING_MARGIN = 1.5;
const DRAFT_OPACITY = 0.78;
/** Faces of a shape before a change: a hint of volume under its edges. */
const BEFORE_OPACITY = 0.12;
const CORNER_PIXELS = 9;
/** A drawn corner sits at the foot of the buildings within this distance (m), if any. */
const LOCAL_GROUND_RADIUS = 40;
interface Flight {
  readonly start: number;
  readonly fromTarget: THREE.Vector3;
  readonly fromOffset: THREE.Vector3;
  readonly toTarget: THREE.Vector3;
  readonly toOffset: THREE.Vector3;
}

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
  const camera = new THREE.PerspectiveCamera(40, 1, NEAR, 60_000);
  const contactShading = createContactShading(renderer, scene, camera);
  const sunPenumbra = createSunPenumbra();
  const raycaster = new THREE.Raycaster();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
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
  // A shape before a change: faint faces, and edges seen through everything, so where it
  // differs from the proposal or the current shape shows.
  const beforeMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: BEFORE_OPACITY,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beforeEdgeMaterial = new THREE.LineBasicMaterial({ depthTest: false, transparent: true });
  const sketchMaterial = new THREE.LineBasicMaterial({ depthTest: false, transparent: true });
  const cornerMaterial = new THREE.PointsMaterial({
    size: CORNER_PIXELS,
    sizeAttenuation: false,
    depthTest: false,
    transparent: true,
  });
  const frame = createLocalFrame();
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
  let controls: OrbitControls | undefined;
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
  let flight: Flight | undefined;
  let heading = Number.NaN;
  let hiddenClasses: ReadonlySet<string> = new Set();
  /** Features a draft replaces, by objectid: the draft is drawn in their place. */
  let replaced: ReadonlySet<string> = new Set();
  /** Whether the replaced features are outlined over the drafts, and that outline. */
  let showingBefore = false;
  let before: THREE.Group | undefined;
  /** An earlier version's shape, outlined. */
  let earlier: THREE.Group | undefined;
  let tool: Tool = "select";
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
  let drafts: THREE.Mesh | undefined;
  let draftBatch: MeshBatch | undefined;
  let draftEdges: THREE.LineSegments | undefined;
  let selectedDraft: string | undefined;
  /** Corners and facades of the shown buildings and drafts by plan cell, for snapping. */
  let modelCells = emptyCells();
  let draftCells = emptyCells();
  /** What the cursor snapped to while drawing, if anything. */
  let snapped: Snap | undefined;
  // Lengths, the area and the snap mark are HTML over the canvas: crisp text at any zoom.
  const labels = document.createElement("div");
  labels.className = "sketch-labels";
  labels.setAttribute("aria-hidden", "true");
  canvas.parentElement?.append(labels);
  const sketchLine = new THREE.Line(new THREE.BufferGeometry(), sketchMaterial);
  const sketchCorners = new THREE.Points(new THREE.BufferGeometry(), cornerMaterial);
  const drawingReferences = createDrawingReferences(renderer.getPixelRatio());
  const guideOverlay = createGuideOverlay(renderer.getPixelRatio());
  const partOverlay = createPartSideOverlay();
  // The outline of an area on its way, on the ground: where features are about to appear.
  const loadingMaterial = new THREE.LineDashedMaterial({
    dashSize: 12,
    gapSize: 8,
    depthTest: false,
    transparent: true,
    opacity: 0.6,
  });
  const loadingLine = new THREE.LineLoop(new THREE.BufferGeometry(), loadingMaterial);
  // A defect in the stored data, seen through whatever is in front of it.
  const defectMaterial = new THREE.LineBasicMaterial({ depthTest: false, transparent: true });
  const defectCornerMaterial = new THREE.PointsMaterial({
    // Smaller than a sketch's corners: a defective polygon can be a few pixels across.
    size: CORNER_PIXELS / 2,
    sizeAttenuation: false,
    depthTest: false,
    transparent: true,
  });
  const defectLines = new THREE.LineSegments(new THREE.BufferGeometry(), defectMaterial);
  const placementMaterial = new THREE.LineBasicMaterial({ depthTest: false, transparent: true });
  const placementLines = new THREE.LineSegments(new THREE.BufferGeometry(), placementMaterial);
  const terrain = createTerrainLayers({
    scene,
    frame,
    contactShading,
    sunPenumbra,
    onDrawn: () => {
      guideOverlay.setTerrain(terrain.meshes);
      showGuides();
      refreshCursor();
      imagery.draw();
    },
  });
  const imagery = createImageryLayers({ scene, renderer, frame, terrain, invalidate });

  const mapOverlay = createMapFeatureOverlay({ scene, camera, canvas, frame, invalidate });
  const defectCorners = new THREE.Points(new THREE.BufferGeometry(), defectCornerMaterial);
  for (const object of [
    sketchLine,
    sketchCorners,
    loadingLine,
    placementLines,
    defectLines,
    defectCorners,
  ]) {
    object.renderOrder = 10;
    object.frustumCulled = false;
    scene.add(object);
  }
  // What a click would select is previewed in the selection's colour, lighter.
  const selectionOutline = createFeatureOutline({ veil: 0.55 });
  const hoverOutline = createFeatureOutline({ veil: 0.35 });
  scene.add(
    drawingReferences.group,
    guideOverlay.group,
    partOverlay.line,
    selectionOutline.group,
    hoverOutline.group,
  );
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
    sketchMaterial.color.copy(palette.draft);
    defectMaterial.color.copy(palette.error);
    placementMaterial.color.copy(palette.draft);
    terrain.setColor(palette.terrain);
    mapOverlay.setColor(palette.reference);
    defectCornerMaterial.color.copy(palette.error);
    beforeMaterial.color.copy(palette.before);
    beforeEdgeMaterial.color.copy(palette.before);
    cornerMaterial.color.copy(palette.draft);
    drawingReferences.setColor(palette.snapTarget);
    guideOverlay.setColor(palette.draft);
    partOverlay.line.material.color.copy(palette.selection);
    selectionOutline.setColor(palette.selection);
    hoverOutline.setColor(palette.selection);
    loadingMaterial.color.copy(palette.selection);
  };
  applyPalette();

  const applyAppearance = () => {
    backdrop.setAppearance(appearance);
    const shaded = appearance.rendering === "shaded";
    edgeMaterial.visible = appearance.edges;
    edgeMaterial.opacity = shaded ? 0.22 : EDGE_OPACITY;
  };
  applyAppearance();

  let settle: ReturnType<typeof setTimeout> | undefined;
  function draw(now: number) {
    pending = 0;
    if (flight !== undefined && controls !== undefined) {
      const t = Math.min(1, (now - flight.start) / FLY_MS);
      const k = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      // Interpolating the offset's length apart from its direction keeps the camera from
      // dipping towards the ground halfway through a flight.
      const length = THREE.MathUtils.lerp(flight.fromOffset.length(), flight.toOffset.length(), k);
      const offset = flight.fromOffset.clone().lerp(flight.toOffset, k).setLength(length);
      controls.target.lerpVectors(flight.fromTarget, flight.toTarget, k);
      camera.position.copy(controls.target).add(offset);
      if (t === 1) flight = undefined;
      controls.update();
      invalidate();
    } else if (controls?.update() === true) {
      // Damping: the camera keeps gliding for a few frames after the pointer stops.
      invalidate();
    }
    contextTiles.update();
    clipToWall();
    if (controls !== undefined) backdrop.fitShadows(camera, controls.target);
    if (mesh !== undefined && appearance.rendering === "shaded") contactShading.update();
    renderer.render(scene, camera);
    placeLabels();
    visibleDraw = previewDraw;
  }

  // A wall looked at straight on (faceWall): while the view stays on it, whatever stands
  // between the camera and the wall is cut away, as in an elevation drawing.
  let facing: { corners: THREE.Vector3[]; outwards: THREE.Vector3 } | undefined;
  const look = new THREE.Vector3();
  const clipToWall = () => {
    camera.getWorldDirection(look);
    const onWall = facing !== undefined && -look.dot(facing.outwards) > FACING_COS;
    const depth = onWall
      ? Math.min(...(facing?.corners ?? []).map((c) => c.clone().sub(camera.position).dot(look)))
      : 0;
    const near = Math.max(NEAR, depth - FACING_MARGIN);
    if (near === camera.near) return;
    camera.near = near;
    camera.updateProjectionMatrix();
    raycaster.near = near;
  };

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

  /** Fog and heading follow the camera. */
  const onCameraChange = () => {
    if (controls === undefined) return;
    const distance = camera.position.distanceTo(controls.target);
    backdrop.fadeFrom(distance);
    const look = controls.target.clone().sub(camera.position);
    const next = Math.atan2(look.dot(frame.east), look.dot(frame.north));
    if (!(Math.abs(next - heading) < 0.005)) {
      heading = next;
      callbacks.onHeading(heading);
    }
  };

  /** Fix the local frame and everything that depends on "up" at the first batch. */
  const establishFrame = (origin: Vec3) => {
    frame.establish(origin);
    loadPartSideTargets();
    // OrbitControls reads `up` once, at construction; areas a few km apart differ by < 0.1°.
    camera.up.copy(frame.up);
    controls = new OrbitControls(camera, canvas);
    controls.screenSpacePanning = false;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.minDistance = 5;
    controls.maxDistance = MAX_DISTANCE;
    controls.zoomToCursor = true;
    controls.enableDamping = !reducedMotion.matches;
    controls.dampingFactor = 0.12;
    controls.listenToKeyEvents(canvas);
    applyMode();
    controls.addEventListener("start", () => {
      flight = undefined;
    });
    // "end" is not sent for keyboard panning, so a pause in camera changes marks the end.
    controls.addEventListener("change", () => {
      onCameraChange();
      invalidate();
      clearTimeout(settle);
      settle = setTimeout(() => {
        if (frame.origin === undefined || controls === undefined) return;
        const t = controls.target;
        callbacks.onMoveEnd(
          [t.x + frame.origin[0], t.y + frame.origin[1], t.z + frame.origin[2]],
          camera.position.distanceTo(t),
        );
        refreshCursor();
      }, SETTLE_MS);
    });

    backdrop.establish();
    contextTiles.establish();
  };

  /**
   * Faint faces and see-through edges of the triangles `indices` of `positions`, placed at
   * `at`: only the vertices used are copied, so it owns its buffers.
   */
  function outline(positions: Float32Array, indices: Uint32Array, at: THREE.Vector3) {
    const geometry = trianglesOf(positions, indices);
    const group = new THREE.Group();
    const lines = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry, EDGE_ANGLE),
      beforeEdgeMaterial,
    );
    lines.renderOrder = 2;
    group.add(new THREE.Mesh(geometry, beforeMaterial), lines);
    group.position.copy(at);
    scene.add(group);
    return group;
  }

  function dropOutline(group: THREE.Group | undefined) {
    if (group === undefined) return;
    scene.remove(group);
    for (const child of group.children) {
      if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
        child.geometry.dispose();
      }
    }
  }

  /** The replaced features' shape over the drafts, while asked for. */
  function drawBefore() {
    dropOutline(before);
    before = undefined;
    if (!showingBefore || batch === undefined || mesh === undefined || replaced.size === 0) {
      return;
    }
    const indices = featureIndices(batch, replaced);
    if (indices.length > 0) before = outline(batch.positions, indices, mesh.position);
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
  const paintDrafts = () => {
    const attribute = drafts?.geometry.getAttribute("color");
    if (draftBatch === undefined || !(attribute instanceof THREE.BufferAttribute)) return;
    const array = attribute.array as Float32Array;
    const selectedObjectid =
      selectedDraft ?? batch?.features[indexOf.get(selected ?? 0) ?? -1]?.objectid;
    const highlighted = draftBatch.features.map(
      (feature, i, all) =>
        feature.objectid === selectedObjectid ||
        (feature.parent !== undefined &&
          feature.parent < i &&
          all[feature.parent]?.objectid === selectedObjectid),
    );
    const openings = openingClasses(draftBatch);
    draftBatch.featureIndex.forEach((index, vertex) => {
      // Openings keep their tone: the walls around them show the selection.
      const color = openings[draftBatch?.classIndex[vertex] ?? 0]
        ? palette.opening
        : highlighted[index]
          ? palette.selection
          : palette.draft;
      array.set([color.r, color.g, color.b], vertex * 3);
    });
    attribute.needsUpdate = true;
    invalidate();
  };

  /**
   * The selection's outline on what is drawn: the selected features and group, and the draft
   * selected or standing in for the selected feature, as `paintDrafts` tints it.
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
    // Each feature of the tree inherits its container's state; containers come first.
    const state = new Map<number, { sel: boolean; hov: boolean; mark?: MarkSeverity }>();
    for (let i = root; i < batch.features.length; i++) {
      const f = batch.features[i];
      if (f === undefined || (i > root && f.parent === undefined)) break;
      const up = f.parent === undefined ? undefined : state.get(f.parent);
      const mark = marked.get(f.id) ?? up?.mark;
      state.set(i, {
        sel: f.id === selected || group.has(f.id) || up?.sel === true,
        // Hovering the selection itself adds nothing; hovering inside it shows where a click goes.
        hov: (f.id === hovered && hovered !== selected) || up?.hov === true,
        ...(mark === undefined ? {} : { mark }),
      });
    }
    const array = attribute.array as Float32Array;
    const mixed = new THREE.Color();
    for (let v = range.start; v < range.start + range.count; v++) {
      const s = state.get(batch.featureIndex[v] ?? root);
      const i = v * 3;
      // A tint over the base colour keeps roofs and walls apart: the form stays readable.
      const [color, mix] = s?.sel
        ? [palette.selection, s.hov ? HOVER_SELECTED_MIX : SELECT_MIX]
        : s?.hov
          ? [palette.hover, HOVER_MIX]
          : s?.mark !== undefined
            ? [palette[s.mark], MARK_MIX]
            : [undefined, 0];
      if (color === undefined) array.set(baseColors.subarray(i, i + 3), i);
      else {
        mixed.fromArray(baseColors, i).lerp(color, mix);
        array.set([mixed.r, mixed.g, mixed.b], i);
      }
    }
    attribute.addUpdateRange(range.start * 3, range.count * 3);
    attribute.needsUpdate = true;
    invalidate();
  };

  /**
   * Walls and roofs in their own tones, by which way each face points; openings in theirs,
   * as the presentation layer says (ADR-0016).
   */
  const baseColorsOf = (next: MeshBatch) => {
    const { normals } = next;
    const out = new Float32Array(normals.length);
    const n = new THREE.Vector3();
    const openings = openingClasses(next);
    for (let i = 0; i < normals.length; i += 3) {
      n.set(normals[i] ?? 0, normals[i + 1] ?? 0, normals[i + 2] ?? 0);
      const c = openings[next.classIndex[i / 3] ?? 0]
        ? palette.opening
        : n.dot(frame.up) > ROOF_COSINE
          ? palette.roof
          : palette.surface;
      out.set([c.r, c.g, c.b], i);
    }
    return out;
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
        occluded: (at) => guideOcclusion(camera, guideRay, [mesh, drafts], at),
      });
      const first = hits[0];
      if (first !== undefined) return { ...partCorner(first), parts: hits };
    }
    raycaster.setFromCamera(
      new THREE.Vector2((pointer.x / rect.width) * 2 - 1, 1 - (pointer.y / rect.height) * 2),
      camera,
    );
    const level = drawingAnchor ?? sketch[0];
    const hit = drawingPlaneHit(
      raycaster.ray,
      { up: frame.up, level: level ?? ground.position },
      level === undefined ? { nearby: cornersNear, radius: LOCAL_GROUND_RADIUS } : undefined,
    );
    if (hit === null) return undefined;
    return snapDrawPoint(
      hit,
      { sketch, square: shift, tolerance: snapTolerance(hit) },
      {
        corners: snapCornersNear,
        facades: facadesNear,
        plan: frame.plan,
        place: frame.toLocal,
        guide: () =>
          guideOverlay.snap({
            camera,
            size,
            pointer,
            radius: SNAP_PIXELS,
            occluded: (point) =>
              guideOcclusion(camera, guideRay, [mesh, drafts, ...terrain.meshes], point),
            tolerance: snapTolerance,
            nearbyLines: (at, reach) => [...facadesNear(at, reach), ...drawnEdges()],
          }),
      },
    );
  };

  const guideRay = new THREE.Raycaster();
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
  /** How far (m) from `point` snapping reaches: SNAP_PIXELS on screen, at its distance. */
  const snapTolerance = (point: THREE.Vector3) =>
    (SNAP_PIXELS *
      2 *
      camera.position.distanceTo(point) *
      Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) /
    canvas.getBoundingClientRect().height;

  /** The edges put down so far, in plan. */
  const drawnEdges = (): PlanSegment[] =>
    sketch.slice(1).map((p, i): PlanSegment => [frame.plan(sketch[i] ?? p), frame.plan(p)]);

  /** Whether the next click gives a rectangle: two corners down in rectangle mode. */
  const onRectangleSide = () => tool === "draw" && rectangle && sketch.length === 2;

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
    if (tool !== "draw" || cursor === undefined) return { points: sketch, closed: sketchClosed };
    const rest = rectangleAt(cursor);
    if (rest !== undefined) return { points: [...sketch, ...rest], closed: true };
    return { points: onRectangleSide() ? sketch : [...sketch, cursor], closed: false };
  };

  let lastPartSideLabel: string | undefined;
  /** Lengths beside each edge, the area inside, and the snap mark, over the canvas. */
  const placeLabels = () => {
    const { points, closed } = shownCorners();
    const wanted: { text: string; at: THREE.Vector3; kind: string }[] = [];
    let partSideLabel: string | undefined;
    // The edge to the pointer, if it would cross the outline, says so before the click.
    const crossing =
      tool === "draw" &&
      cursor !== undefined &&
      crossesOutline(sketch.map(frame.plan), frame.plan(cursor));
    sketchMaterial.color.copy(crossing ? palette.error : palette.draft);
    if (tool === "draw") {
      points.slice(1).forEach((p, i) => {
        const q = points[i];
        if (q === undefined) return;
        if (crossing && i === points.length - 2) {
          wanted.push({
            text: `${metres(p.distanceTo(q))} · crosses the outline`,
            at: p.clone().add(q).multiplyScalar(0.5),
            kind: "length crossing",
          });
          return;
        }
        wanted.push({
          text: metres(p.distanceTo(q)),
          at: p.clone().add(q).multiplyScalar(0.5),
          kind: "length",
        });
      });
      const [first, last] = [points[0], points.at(-1)];
      if (closed && first !== undefined && last !== undefined) {
        wanted.push({
          text: metres(first.distanceTo(last)),
          at: first.clone().add(last).multiplyScalar(0.5),
          kind: "length",
        });
      }
      if (points.length >= 3) {
        const middle = points
          .reduce((m, p) => m.add(p), new THREE.Vector3())
          .divideScalar(points.length);
        wanted.push({
          text: `${planArea(points.map(frame.plan)).toFixed(1)} m²`,
          at: middle,
          kind: "area",
        });
      }
      if (cursor !== undefined && snapped !== undefined) {
        wanted.push({ text: "", at: cursor, kind: `snap snap-${snapped}` });
      }
      if (guideAnchor !== undefined)
        wanted.push({ text: "", at: guideAnchor, kind: "guide-anchor" });
      const sides = previewDraw?.point.parts;
      const side = sides?.[0];
      if (side !== undefined && pendingPart === undefined) {
        const height = buildingPartSideHeight(side.side);
        const detail =
          height === undefined
            ? `${metres(side.side.ends[0][2])} to ${metres(side.side.ends[1][2])}`
            : metres(height);
        partSideLabel =
          (sides?.length ?? 0) > 1
            ? "Click to choose a base edge"
            : `${side.side.label} · ${detail}`;
      }
    }
    if (partSideLabel !== lastPartSideLabel) {
      lastPartSideLabel = partSideLabel;
      callbacks.onPartSideLabel?.(partSideLabel);
    }
    // A rectangle placed with the point tool (an opening in a wall): its width and height.
    if (tool === "point" && closed && points.length === 4) {
      for (const [p, q] of [
        [points[0], points[1]],
        [points[1], points[2]],
      ]) {
        if (p === undefined || q === undefined) continue;
        const at = p.clone().add(q).multiplyScalar(0.5);
        wanted.push({ text: metres(p.distanceTo(q)), at, kind: "length" });
      }
    }
    while (labels.children.length > wanted.length) labels.lastChild?.remove();
    while (labels.children.length < wanted.length) labels.append(document.createElement("span"));
    const { clientWidth: width, clientHeight: height } = canvas;
    wanted.forEach((label, i) => {
      const element = labels.children[i] as HTMLElement;
      const screen = label.at.clone().project(camera);
      element.className = `sketch-label ${label.kind}`;
      element.textContent = label.text;
      element.hidden = screen.z > 1;
      element.style.translate = `${((screen.x + 1) / 2) * width}px ${((1 - screen.y) / 2) * height}px`;
    });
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
    if (tool === "draw" && cursor !== undefined) {
      const pointer = cursor;
      const at = frame.plan(pointer);
      drawingReferences.showTraces(
        {
          at,
          tolerance: snapTolerance(pointer),
          corners: (radius) => snapCornersNear(pointer, radius).map(frame.plan),
          edges: (radius) => facadesNear(at, radius),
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
    if (controls === undefined) return;
    controls.mouseButtons.LEFT = boxing() ? null : THREE.MOUSE.ROTATE;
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
      if (pendingPart !== undefined) return;
      const pointer = { x: event.clientX, y: event.clientY, shift: event.shiftKey };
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
      snap: snapTolerance(origin.clone().add(direction)),
    };
  };
  /** The point under a canvas point, at the nearest corner of the model or a map layer within SNAP_PIXELS. */
  const snappedPointAt = (clientX: number, clientY: number): Vec3 | undefined => {
    const at = pointAt(clientX, clientY);
    const o = frame.origin;
    if (at === undefined || o === undefined) return undefined;
    const hit = frame.local(at);
    const tolerance = snapTolerance(hit);
    let best = hit;
    let bestDistance = tolerance;
    for (const v of snapCornersNear(hit, tolerance)) {
      const d = v.distanceTo(hit);
      if (d < bestDistance) [best, bestDistance] = [v, d];
    }
    return [best.x + o[0], best.y + o[1], best.z + o[2]];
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
  // While drawing, the rubber band follows every frame the pointer moves, not a rest.
  let drawFrame = 0;
  let lastPointer: DrawPointer | undefined;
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
    if (tool === "draw" && lastPointer !== undefined && drawFrame === 0)
      drawFrame = requestAnimationFrame(followCursor);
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
      lastPointer = { x: event.clientX, y: event.clientY, shift: event.shiftKey };
      refreshCursor();
    }
    if (tool === "point" && callbacks.onPointerRay !== undefined) {
      rayPointer = { x: event.clientX, y: event.clientY };
      if (rayFrame === 0) rayFrame = requestAnimationFrame(followRay);
    }
    hoverTimer = setTimeout(() => {
      callbacks.onPointer(
        tool === "draw" ? cursor && frame.earth(cursor) : pointAt(event.clientX, event.clientY),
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
  // Shift pressed or let go with the pointer at rest still changes where the corner goes.
  const onShift = (event: KeyboardEvent) => {
    if (event.key !== "Shift" || tool !== "draw" || lastPointer === undefined) return;
    lastPointer = { ...lastPointer, shift: event.type === "keydown" };
    refreshCursor();
  };
  document.addEventListener("keydown", onShift);
  document.addEventListener("keyup", onShift);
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
    lastPointer = undefined;
    cursor = undefined;
    snapped = undefined;
    guideAnchor = undefined;
    visibleDraw = previewDraw = undefined;
    drawSketch();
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

  /** Move the camera so it looks at `target` from `offset`; animated unless motion is reduced. */
  const flyTo = (target: THREE.Vector3, offset: THREE.Vector3) => {
    if (controls === undefined) return;
    if (reducedMotion.matches) {
      controls.target.copy(target);
      camera.position.copy(target).add(offset);
      controls.update();
      return;
    }
    flight = {
      start: performance.now(),
      fromTarget: controls.target.clone(),
      fromOffset: camera.position.clone().sub(controls.target),
      toTarget: target,
      toOffset: offset,
    };
    invalidate();
  };

  /** Horizontal direction from the target back to the camera; oblique at the first frame. */
  const backwards = () => {
    const offset =
      controls === undefined ? undefined : camera.position.clone().sub(controls.target);
    const flat = offset?.addScaledVector(frame.up, -offset.dot(frame.up));
    return flat !== undefined && flat.lengthSq() > 1e-6
      ? flat.normalize()
      : frame.north.clone().negate().addScaledVector(frame.east, 0.6).normalize();
  };

  /** Look at `center` from `distance` metres, keeping the heading the person chose. */
  const frameAt = (center: THREE.Vector3, distance: number, animate: boolean) => {
    const offset = backwards()
      .multiplyScalar(Math.cos(FRAME_PITCH) * distance)
      .addScaledVector(frame.up, Math.sin(FRAME_PITCH) * distance);
    if (animate) {
      flyTo(center, offset);
    } else if (controls !== undefined) {
      controls.target.copy(center);
      camera.position.copy(center).add(offset);
      controls.update();
    }
  };

  /**
   * Fit the extent on both axes, including when the side panels leave a narrow scene; from
   * `facing`, a direction away from it, or else from the heading the person chose.
   */
  const frameBox = (box: THREE.Box3, facing?: THREE.Vector3): boolean => {
    if (controls === undefined || box.isEmpty()) return false;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const halfVertical = THREE.MathUtils.degToRad(camera.fov) / 2;
    const halfFov = Math.atan(Math.tan(halfVertical) * Math.min(camera.aspect, 1));
    const distance = Math.max((1.1 * sphere.radius) / Math.sin(halfFov), MIN_FRAME_DISTANCE);
    controls.maxDistance = Math.max(MAX_DISTANCE, distance);
    if (distance + sphere.radius > camera.far) {
      camera.far = distance + 2 * sphere.radius;
      camera.updateProjectionMatrix();
    }
    if (facing === undefined) frameAt(sphere.center, distance, true);
    else flyTo(sphere.center, facing.clone().normalize().multiplyScalar(distance));
    return true;
  };

  /** Fly to the vertices `range` of `positions`, drawn at `offset`. */
  const frameRange = (positions: Float32Array, range: FeatureRange, offset: THREE.Vector3) => {
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    for (let i = range.start * 3; i < (range.start + range.count) * 3; i += 3) {
      box.expandByPoint(point.set(positions[i] ?? 0, positions[i + 1] ?? 0, positions[i + 2] ?? 0));
    }
    box.translate(offset);
    const size = box.getSize(new THREE.Vector3()).length();
    frameAt(box.getCenter(new THREE.Vector3()), Math.max(size * 2.5, MIN_FRAME_DISTANCE), true);
  };

  const frameFeature = (featureId: number): boolean => {
    const range = ranges.get(featureId);
    if (range === undefined || mesh === undefined || batch === undefined) return false;
    frameRange(batch.positions, range, mesh.position);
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
      baseColors = baseColorsOf(next);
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
        if (first) frameAt(center, Math.max(sphere.radius, MIN_FRAME_DISTANCE), false);
      }
      renderer.shadowMap.needsUpdate = sun.castShadow;
      refreshCursor();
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
      paintDrafts();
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
      return frameBox(box3);
    },

    frameExtent(corners) {
      return frameBox(new THREE.Box3().setFromPoints(corners.map(frame.local)));
    },

    faceWall(wall) {
      facing =
        wall === undefined
          ? undefined
          : {
              corners: wall.corners.map(frame.local),
              outwards: new THREE.Vector3(...wall.outwards),
            };
      invalidate();
      if (facing === undefined) return false;
      return frameBox(new THREE.Box3().setFromPoints(facing.corners), facing.outwards);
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
      paintDrafts();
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
      frameRange(draftBatch.positions, range, drafts.position);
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
      dropOutline(earlier);
      earlier = undefined;
      if (next !== undefined && next.indices.length > 0 && frame.origin !== undefined) {
        earlier = outline(next.positions, next.indices, frame.local(next.origin));
      }
      invalidate();
    },

    frameAll() {
      if (mesh === undefined) return;
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox;
      if (box !== null) frameBox(box.clone().translate(mesh.position));
    },

    faceNorth() {
      if (controls === undefined) return;
      const offset = camera.position.clone().sub(controls.target);
      const height = offset.dot(frame.up);
      const across = offset.addScaledVector(frame.up, -height).length();
      flyTo(
        controls.target.clone(),
        frame.north.clone().multiplyScalar(-across).addScaledVector(frame.up, height),
      );
    },

    setTool(next) {
      tool = next;
      applyMode();
      if (tool !== "select") {
        setHovered(undefined);
        canvas.dataset.tool = tool;
      } else delete canvas.dataset.tool;
      if (tool !== "draw") {
        pendingPart = undefined;
        callbacks.onPartSideChoices?.(undefined);
        lastPointer = undefined;
        cursor = undefined;
        snapped = undefined;
        guideAnchor = undefined;
        visibleDraw = previewDraw = undefined;
        guides = [];
        setDrawingAnchor(undefined);
        showGuides();
      }
      drawSketch();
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

    addGuide(distance) {
      if (tool !== "draw" || cursor === undefined || !(distance >= 0)) return false;
      const at = frame.plan(cursor);
      const reach = Math.max(FACADE_REACH, snapTolerance(cursor));
      const line = segmentNear(at, [...facadesNear(at, reach), ...drawnEdges()], reach);
      if (line === undefined) return false;
      if (drawingAnchor === undefined) setDrawingAnchor(cursor);
      guides = [...guides, guideFrom(line, at, distance)];
      showGuides();
      refreshCursor();
      drawSketch();
      return true;
    },

    showLoading(area) {
      loadingLine.geometry.dispose();
      loadingLine.geometry = new THREE.BufferGeometry();
      if (area !== undefined && frame.origin !== undefined) {
        const centre = frame.local(area.centre);
        // On the ground, the height the shown features stand on.
        centre.addScaledVector(frame.up, ground.position.dot(frame.up) - centre.dot(frame.up));
        const r = area.radius;
        const corners = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([e = 0, n = 0]) =>
          centre
            .clone()
            .addScaledVector(frame.east, e * r)
            .addScaledVector(frame.north, n * r),
        );
        loadingLine.geometry.setFromPoints(corners);
        loadingLine.computeLineDistances();
      }
      invalidate();
    },

    setRectangle(on) {
      rectangle = on;
      drawSketch();
    },

    topView() {
      if (controls === undefined) return;
      const distance = camera.position.distanceTo(controls.target);
      // Straight down, north at the top: a hair to the south keeps "up" defined.
      flyTo(
        controls.target.clone(),
        frame.up
          .clone()
          .multiplyScalar(distance)
          .addScaledVector(frame.north, -distance * 1e-3),
      );
    },

    showDefect(lines) {
      for (const object of [defectLines, defectCorners]) {
        object.geometry.dispose();
        object.geometry = new THREE.BufferGeometry();
      }
      if (frame.origin !== undefined && lines.length > 0) {
        const segments = lines.flatMap((line) =>
          line.slice(1).flatMap((to, i) => [frame.local(line[i] as Vec3), frame.local(to)]),
        );
        defectLines.geometry.setFromPoints(segments);
        defectCorners.geometry.setFromPoints(lines.flat().map(frame.local));
        frameBox(new THREE.Box3().setFromPoints(segments));
      }
      invalidate();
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
      refreshCursor();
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
      placementLines.geometry.dispose();
      placementLines.geometry = new THREE.BufferGeometry();
      if (frame.origin !== undefined && lines.length > 0) {
        const segments = lines.flatMap((line) =>
          line.slice(1).flatMap((to, i) => [frame.local(line[i] as Vec3), frame.local(to)]),
        );
        placementLines.geometry.setFromPoints(segments);
        frameBox(new THREE.Box3().setFromPoints(segments));
      }
      invalidate();
    },

    showSketch(points, closed = false) {
      if (tool === "draw" && points.length === 0 && sketch.length > 0 && guides.length === 0)
        setDrawingAnchor(undefined);
      sketch = points.map(frame.local);
      sketchClosed = closed;
      visibleDraw = previewDraw = undefined;
      if (tool !== "draw" || lastPointer === undefined) drawSketch();
      else refreshCursor();
    },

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
        paintDrafts();
      }
      draftCells = batchCells(draftBatch, drafts?.position, frame);
      showSelection();
      renderer.shadowMap.needsUpdate = sun.castShadow;
      refreshCursor();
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
      paintDrafts();
      if (batch !== undefined) {
        baseColors = baseColorsOf(batch);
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
      clearTimeout(settle);
      clearTimeout(hoverTimer);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("dblclick", onDoubleClick);
      document.removeEventListener("keydown", onShift);
      document.removeEventListener("keyup", onShift);
      document.removeEventListener("keydown", onAlt);
      document.removeEventListener("keyup", onAlt);
      window.removeEventListener("blur", onBlur);
      box.remove();
      cancelAnimationFrame(drawFrame);
      cancelAnimationFrame(rayFrame);
      labels.remove();
      controls?.dispose();
      contactShading.dispose();
      contextTiles.dispose();
      mesh?.geometry.dispose();
      edges?.geometry.dispose();
      drafts?.geometry.dispose();
      draftEdges?.geometry.dispose();
      sketchLine.geometry.dispose();
      sketchCorners.geometry.dispose();
      mapOverlay.dispose();
      imagery.dispose();
      drawingReferences.dispose();
      guideOverlay.dispose();
      partOverlay.dispose();
      selectionOutline.dispose();
      hoverOutline.dispose();
      loadingLine.geometry.dispose();
      backdrop.dispose();
      for (const m of [
        material,
        edgeMaterial,
        draftMaterial,
        beforeMaterial,
        beforeEdgeMaterial,
        sketchMaterial,
        cornerMaterial,
        loadingMaterial,
      ]) {
        m.dispose();
      }
      renderer.dispose();
    },
  };
  return viewport;
}

/** Marks by FEATURE id for the features of a batch. */
/** What a click found: a feature of the model, or a draft by objectid. */
type Picked = { readonly feature: PickedFeature } | { readonly draft: string };

type DrawPointer = { readonly x: number; readonly y: number; readonly shift: boolean };

const sameDrawPointer = (a: DrawPointer, b: DrawPointer) =>
  a.x === b.x && a.y === b.y && a.shift === b.shift;

/** A length as the panels show it: metres to the centimetre. */
const metres = (m: number) => `${m.toFixed(2)} m`;

/** Per class of the batch, whether it is shown as an opening. */
const openingClasses = (batch: MeshBatch) =>
  batch.classes.map((className) => faceOf(className).tone === "opening");

function markedIn(batch: MeshBatch, marks: ReadonlyMap<string, MarkSeverity>) {
  const out = new Map<number, MarkSeverity>();
  if (marks.size === 0) return out;
  for (const feature of batch.features) {
    const mark = marks.get(feature.objectid);
    if (mark !== undefined) out.set(feature.id, mark);
  }
  return out;
}
