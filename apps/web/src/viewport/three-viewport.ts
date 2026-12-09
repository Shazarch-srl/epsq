import { buildingPartSideHeight, type MeshBatch, type Vec3 } from "@epsq/geometry";
import { faceOf } from "@epsq/schema";
import { TilesRenderer } from "3d-tiles-renderer";
import { GLTFExtensionsPlugin, ImplicitTilingPlugin } from "3d-tiles-renderer/plugins";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { PartContactPoint } from "../part-contact.ts";
import { CONTACT_LAYER, createContactShading } from "./contact-shading.ts";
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
import { createPartSideOverlay, type PartSideHit } from "./part-side-overlay.ts";
import {
  crossesOutline,
  facadesOf,
  type Guide,
  guideFrom,
  type PlanPoint,
  type PlanSegment,
  planArea,
  rectangleFrom,
  segmentNear,
} from "./sketch.ts";
import { createSunPenumbra } from "./sun-penumbra.ts";
import type {
  Drape,
  ImageryLayer,
  MapFeatures,
  MarkSeverity,
  PartSideDrawing,
  PickedFeature,
  PointerMode,
  PointerRay,
  TerrainDetail,
  Tool,
  ViewAppearance,
  Viewport,
  ViewportCallbacks,
  ViewportColors,
} from "./viewport.ts";

/** What GLTFExtensionsPlugin attaches to tile meshes (EXT_mesh_features, EXT_structural_metadata). */
interface TileMetadata {
  readonly meshFeatures?: { getFeatureInfo(): { propertyTable?: number | null }[] };
  readonly structuralMetadata?: {
    getPropertyTableData(tables: (number | null | undefined)[], ids: (number | null)[]): unknown[];
  };
}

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
/** Hover inside the selection: its own colour, strong enough to tell apart, form still read. */
const HOVER_SELECTED_MIX = 0.85;
/** Faces whose normal is closer to up than this read as roofs; it is a look, not a class. */
const ROOF_COSINE = 0.35;
const GROUND_SIZE = 100_000;
const GRID_SIZE = 4000;
const GRID_STEP = 50;
const SHADOW_MAP_SIZE = 2048;
const SUN_DISTANCE = 2000;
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
/** Side of the cells (m) building corners are filed in, so snapping looks only nearby. */
const SNAP_CELL = 10;
/** A vector layer's feature is picked by a click this close to it, in pixels. */
const MAP_PICK_PIXELS = 8;
/** Map layers' lines are drawn this far (m) above where they lie, clear of the terrain. */
const MAP_LIFT = 0.3;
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
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, NEAR, 60_000);
  const contactShading = createContactShading(renderer, scene, camera);
  const sunPenumbra = createSunPenumbra();
  const raycaster = new THREE.Raycaster();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let palette = parse(colors);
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
  // The ground is a backdrop: drawn first, never hiding a building that sits below it.
  const groundMaterial = new THREE.MeshBasicMaterial({ depthWrite: false });
  const groundShadows = new THREE.ShadowMaterial({ opacity: 0.44, depthWrite: false });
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
  contactShading.receive(groundMaterial);
  contactShading.receive(draftMaterial, "beveled");
  sunPenumbra.receive(material);
  sunPenumbra.receive(draftMaterial);
  sunPenumbra.receive(groundShadows);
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
  const sky = new THREE.HemisphereLight(0xffffff, 0xffffff, 1.6);
  const sun = new THREE.DirectionalLight(0xffffff, 1.7);
  sun.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  sun.shadow.camera.far = 2 * SUN_DISTANCE;
  sun.shadow.intensity = 0.82;
  const sunOffset = new THREE.Vector3();
  let shadowReach = 0;
  scene.fog = new THREE.Fog(0xffffff, 1, 2);

  const ground = new THREE.Group();
  const groundPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE).rotateX(-Math.PI / 2),
    groundMaterial,
  );
  groundPlane.renderOrder = -2;
  groundPlane.layers.enable(CONTACT_LAYER);
  const shadowPlane = new THREE.Mesh(groundPlane.geometry, groundShadows);
  shadowPlane.receiveShadow = true;
  shadowPlane.renderOrder = -2;
  shadowPlane.position.y = -0.02;
  const grid = makeGrid();
  grid.renderOrder = -1;
  ground.add(groundPlane, shadowPlane, grid);
  ground.visible = false;

  let frameOrigin: Vec3 | undefined;
  let controls: OrbitControls | undefined;
  let up = new THREE.Vector3(0, 0, 1);
  let east = new THREE.Vector3(1, 0, 0);
  let north = new THREE.Vector3(0, 1, 0);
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
  let tiles: TilesRenderer | undefined;
  let tilesetUrl: string | undefined;
  let hidden: ReadonlySet<string> = new Set();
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
  /** Corners of the shown buildings by plan cell, for snapping. */
  let cornerCells = new Map<string, THREE.Vector3[]>();
  /** Facades of the shown buildings, seen from above, by every plan cell they cross. */
  let facadeCells = new Map<string, PlanSegment[]>();
  let draftCornerCells = new Map<string, THREE.Vector3[]>();
  let draftFacadeCells = new Map<string, PlanSegment[]>();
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
  // Terrain layers (ADR-0021): matte, behind the model's faces where they meet, receiving shadows.
  // The detail near the camera sits a little in front of the whole layer where both are drawn.
  const terrainMaterials = [false, true].flatMap((detail) =>
    [false, true].map(
      (seeThrough) =>
        new THREE.MeshStandardMaterial({
          roughness: 1,
          polygonOffset: true,
          polygonOffsetFactor: detail ? 1 : 2,
          polygonOffsetUnits: detail ? 1 : 2,
          transparent: seeThrough,
          opacity: seeThrough ? 0.45 : 1,
          depthWrite: !seeThrough,
        }),
    ),
  );
  const terrainMaterial = (detail: boolean, seeThrough: boolean) =>
    terrainMaterials[(detail ? 2 : 0) + (seeThrough ? 1 : 0)] as THREE.MeshStandardMaterial;
  contactShading.receive(terrainMaterial(false, false));
  contactShading.receive(terrainMaterial(true, false));
  for (const material of terrainMaterials) sunPenumbra.receive(material);
  const terrainBatches = new Map<string, MeshBatch>();
  const terrainDetails = new Map<string, TerrainDetail>();
  let seeThroughTerrains: ReadonlySet<string> = new Set();
  const terrainMeshes: THREE.Mesh[] = [];
  /** Draw the terrain layers given so far; they wait for the frame the model sets. */
  const drawTerrain = () => {
    for (const mesh of terrainMeshes) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    terrainMeshes.length = 0;
    if (frameOrigin === undefined) return;
    const add = (batch: MeshBatch, indices: Uint32Array, material: THREE.MeshStandardMaterial) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(batch.positions, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(batch.normals, 3));
      geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(local(batch.origin));
      mesh.receiveShadow = true;
      if (!material.transparent) mesh.layers.enable(CONTACT_LAYER);
      scene.add(mesh);
      terrainMeshes.push(mesh);
    };
    for (const [id, batch] of terrainBatches) {
      const seeThrough = seeThroughTerrains.has(id);
      const detail = terrainDetails.get(id);
      add(
        batch,
        detail === undefined ? batch.indices : outsideDetail(batch, detail),
        terrainMaterial(false, seeThrough),
      );
      if (detail !== undefined)
        add(detail.batch, detail.batch.indices, terrainMaterial(true, seeThrough));
    }
    guideOverlay.setTerrain(terrainMeshes);
    showGuides();
    refreshCursor();
    drawImagery();
  };

  // Map layers (ADR-0022): imagery over the terrain, a plane or a wall, unlit, as photographed.
  let imagery: readonly ImageryLayer[] = [];
  const imageryMeshes: THREE.Mesh[] = [];
  const textures = new Map<HTMLCanvasElement, THREE.CanvasTexture>();
  /** Triangles of a drape to draw, and how far its faces are pulled forward over what they lie on. */
  const drapeShape = (drape: Drape, drapes: readonly Drape[]) => {
    for (const [id, batch] of terrainBatches) {
      if (batch !== drape.batch) continue;
      const detail = terrainDetails.get(id);
      return {
        indices: detail === undefined ? batch.indices : outsideDetail(batch, detail),
        offset: 1.5,
      };
    }
    for (const detail of terrainDetails.values()) {
      if (detail.batch === drape.batch) return { indices: drape.batch.indices, offset: 0.5 };
    }
    const finer =
      drape.within === undefined ? drapes.find((d) => d.within !== undefined) : undefined;
    return {
      indices:
        finer?.within === undefined
          ? drape.batch.indices
          : outsideDetail(drape.batch, finer.within),
      offset: -1,
    };
  };
  const drawImagery = () => {
    for (const mesh of imageryMeshes) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    imageryMeshes.length = 0;
    const used = new Set<HTMLCanvasElement>();
    if (frameOrigin !== undefined) {
      imagery.forEach((layer, order) => {
        for (const drape of layer.drapes) {
          // A drape must give every vertex its place in the image.
          if (drape.uvs.length / 2 !== drape.batch.positions.length / 3) continue;
          const { indices, offset } = drapeShape(drape, layer.drapes);
          let texture = textures.get(drape.image);
          if (texture === undefined) {
            texture = new THREE.CanvasTexture(drape.image);
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
            textures.set(drape.image, texture);
          }
          used.add(drape.image);
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute("position", new THREE.BufferAttribute(drape.batch.positions, 3));
          geometry.setAttribute("uv", new THREE.BufferAttribute(drape.uvs, 2));
          geometry.setIndex(new THREE.BufferAttribute(indices, 1));
          geometry.computeBoundingSphere();
          const mesh = new THREE.Mesh(
            geometry,
            new THREE.MeshBasicMaterial({
              map: texture,
              transparent: true,
              opacity: layer.opacity,
              depthWrite: false,
              side: THREE.DoubleSide,
              polygonOffset: true,
              polygonOffsetFactor: offset,
              polygonOffsetUnits: offset,
            }),
          );
          mesh.position.copy(local(drape.batch.origin));
          // Bottom layer first; over the terrain and the model's faces, under the overlays.
          mesh.renderOrder = 1 + order;
          scene.add(mesh);
          imageryMeshes.push(mesh);
        }
      });
    }
    for (const [image, texture] of textures) {
      if (used.has(image)) continue;
      texture.dispose();
      textures.delete(image);
    }
    invalidate();
  };

  // Vector map layers: lines and points in one colour, a little above where they lie.
  const mapLineMaterial = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.9 });
  const mapPointMaterial = new THREE.PointsMaterial({
    size: CORNER_PIXELS * 0.75,
    sizeAttenuation: false,
    transparent: true,
  });
  const mapLines = new THREE.LineSegments(new THREE.BufferGeometry(), mapLineMaterial);
  const mapPoints = new THREE.Points(new THREE.BufferGeometry(), mapPointMaterial);
  for (const object of [mapLines, mapPoints]) {
    object.renderOrder = 5;
    object.frustumCulled = false;
  }
  let mapFeatures: readonly MapFeatures[] = [];
  /** Shown segments and points (local), each with its layer and feature, to pick. */
  let mapPickable: { layer: string; index: number; points: THREE.Vector3[]; segments: boolean }[] =
    [];
  /** Vector layers' vertices and edges by plan cell: drawing snaps to them as to buildings. */
  let mapCornerCells = new Map<string, THREE.Vector3[]>();
  let mapEdgeCells = new Map<string, PlanSegment[]>();
  const drawMapFeatures = () => {
    for (const object of [mapLines, mapPoints]) {
      object.geometry.dispose();
      object.geometry = new THREE.BufferGeometry();
    }
    mapPickable = [];
    mapCornerCells = new Map();
    mapEdgeCells = new Map();
    if (frameOrigin === undefined) return;
    if (mapLines.parent === null) scene.add(mapLines, mapPoints);
    const lift = (p: Vec3) => local(p).addScaledVector(up, MAP_LIFT);
    const segments: THREE.Vector3[] = [];
    const points: THREE.Vector3[] = [];
    for (const { layer, features } of mapFeatures) {
      for (const feature of features) {
        for (const line of feature.lines) {
          const at = line.map(lift);
          at.slice(1).forEach((to, i) => {
            const from = at[i] as THREE.Vector3;
            segments.push(from, to);
            fileEdge(mapEdgeCells, [plan(from), plan(to)]);
          });
          mapPickable.push({ layer, index: feature.index, points: at, segments: true });
        }
        const dots = feature.points.map(lift);
        points.push(...dots);
        if (dots.length > 0) {
          mapPickable.push({ layer, index: feature.index, points: dots, segments: false });
        }
        for (const v of [...feature.vertices, ...feature.points].map(lift)) {
          const key = cellOf(v).join(",");
          const cell = mapCornerCells.get(key);
          if (cell === undefined) mapCornerCells.set(key, [v]);
          else cell.push(v);
        }
      }
    }
    mapLines.geometry.setFromPoints(segments);
    mapPoints.geometry.setFromPoints(points);
    invalidate();
  };
  /** File a plan segment under every cell it crosses. */
  const fileEdge = (cells: Map<string, PlanSegment[]>, edge: PlanSegment) => {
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
        const key = `${i},${j}`;
        const cell = cells.get(key);
        if (cell === undefined) cells.set(key, [edge]);
        else cell.push(edge);
      }
    }
  };
  /** The vector feature nearest a canvas point within MAP_PICK_PIXELS, if any. */
  const mapFeatureAt = (clientX: number, clientY: number) => {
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
    let bestDistance = MAP_PICK_PIXELS;
    for (const item of mapPickable) {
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
        if (d < bestDistance) [best, bestDistance] = [{ layer: item.layer, index: item.index }, d];
      });
    }
    return best;
  };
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
  // What the pointer is on reads in one colour, in view inside the selection or out of sight.
  const selectionOutline = createFeatureOutline({ veil: 0.55 });
  const hoverOutline = createFeatureOutline({ veil: 0.35 });
  scene.add(
    drawingReferences.group,
    guideOverlay.group,
    partOverlay.line,
    selectionOutline.group,
    hoverOutline.group,
  );
  const keptIndex = new WeakMap<THREE.BufferGeometry, THREE.BufferAttribute>();
  const objectidsOf = new WeakMap<THREE.Mesh, Map<number, string>>();

  const applyPalette = () => {
    scene.background = palette.background;
    scene.fog?.color.copy(palette.background);
    groundMaterial.color.copy(palette.ground);
    grid.material.color.copy(palette.grid);
    edgeMaterial.color.copy(palette.edge);
    sketchMaterial.color.copy(palette.draft);
    defectMaterial.color.copy(palette.error);
    placementMaterial.color.copy(palette.draft);
    for (const material of terrainMaterials) material.color.copy(palette.terrain);
    mapLineMaterial.color.copy(palette.reference);
    mapPointMaterial.color.copy(palette.reference);
    defectCornerMaterial.color.copy(palette.error);
    beforeMaterial.color.copy(palette.before);
    beforeEdgeMaterial.color.copy(palette.before);
    cornerMaterial.color.copy(palette.draft);
    drawingReferences.setColor(palette.snapTarget);
    guideOverlay.setColor(palette.draft);
    partOverlay.line.material.color.copy(palette.selection);
    selectionOutline.setColor(palette.selection);
    hoverOutline.setColor(palette.hoverSelected);
    loadingMaterial.color.copy(palette.selection);
    sky.color.copy(palette.background).lerp(new THREE.Color(0xffffff), 0.6);
    sky.groundColor.copy(palette.groundLight);
    if (appearance.rendering === "shaded") sun.color.copy(palette.sunlight);
  };
  applyPalette();

  const aimSun = () => {
    // Raking daylight in Shaded makes changes of height and setbacks easier to see.
    sunOffset
      .copy(up)
      .multiplyScalar(appearance.rendering === "shaded" ? 0.52 : 0.8)
      .addScaledVector(north, -0.5)
      .addScaledVector(east, -0.35)
      .setLength(SUN_DISTANCE);
    sun.position.copy(sun.target.position).add(sunOffset);
  };

  const applyAppearance = () => {
    const shaded = appearance.rendering === "shaded";
    if (sun.castShadow !== shaded) {
      sun.castShadow = shaded;
      renderer.shadowMap.needsUpdate = shaded;
      if (frameOrigin !== undefined) aimSun();
      if (!shaded) {
        sun.shadow.dispose();
        sun.shadow.map = null;
        contactShading.dispose();
      }
    }
    if (shaded) sun.color.copy(palette.sunlight);
    else sun.color.setScalar(1);
    sun.intensity = shaded ? 2.25 : 1.7;
    sky.intensity = shaded ? 1.55 : 1.6;
    shadowPlane.visible = shaded;
    grid.visible = appearance.grid;
    edgeMaterial.visible = appearance.edges;
    edgeMaterial.opacity = shaded ? 0.22 : EDGE_OPACITY;
  };
  applyAppearance();

  let pending = 0;
  let settle: ReturnType<typeof setTimeout> | undefined;
  const invalidate = () => {
    if (pending === 0) pending = requestAnimationFrame(draw);
  };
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
    if (tiles !== undefined) {
      camera.updateMatrixWorld();
      tiles.update();
    }
    clipToWall();
    fitShadows();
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

  /** Keep shadow detail near the view and reuse the map through small camera movements. */
  function fitShadows() {
    if (!sun.castShadow || controls === undefined) return;
    const distance = camera.position.distanceTo(controls.target);
    const reach = THREE.MathUtils.clamp(distance * Math.max(1, camera.aspect), 24, 1600);
    if (
      reach >= shadowReach * 0.8 &&
      reach <= shadowReach * 1.25 &&
      sun.target.position.distanceTo(controls.target) <= shadowReach * 0.25
    ) {
      return;
    }
    shadowReach = reach;
    sun.target.position.copy(controls.target);
    sun.position.copy(controls.target).add(sunOffset);
    const shadowCamera = sun.shadow.camera;
    shadowCamera.left = shadowCamera.bottom = -reach;
    shadowCamera.right = shadowCamera.top = reach;
    shadowCamera.updateProjectionMatrix();
    sunPenumbra.fit(sun.shadow);
    renderer.shadowMap.needsUpdate = true;
  }

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (width === 0 || height === 0) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    tiles?.setResolutionFromRenderer(camera, renderer);
    invalidate();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  /** Fog and heading follow the camera. */
  const onCameraChange = () => {
    if (controls === undefined) return;
    const distance = camera.position.distanceTo(controls.target);
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = distance * 2.5;
      scene.fog.far = distance * 10 + 1500;
    }
    const look = controls.target.clone().sub(camera.position);
    const next = Math.atan2(look.dot(east), look.dot(north));
    if (!(Math.abs(next - heading) < 0.005)) {
      heading = next;
      callbacks.onHeading(heading);
    }
  };

  /** Fix the local frame and everything that depends on "up" at the first batch. */
  const establishFrame = (origin: Vec3) => {
    frameOrigin = origin;
    loadPartSideTargets();
    up = new THREE.Vector3(...origin).normalize();
    east = new THREE.Vector3(0, 0, 1).cross(up).normalize();
    north = up.clone().cross(east);
    // OrbitControls reads `up` once, at construction; areas a few km apart differ by < 0.1°.
    camera.up.copy(up);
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
        if (frameOrigin === undefined || controls === undefined) return;
        const t = controls.target;
        callbacks.onMoveEnd(
          [t.x + frameOrigin[0], t.y + frameOrigin[1], t.z + frameOrigin[2]],
          camera.position.distanceTo(t),
        );
        refreshCursor();
      }, SETTLE_MS);
    });

    aimSun();
    sky.position.copy(up);
    // The grid and plane lie in their own XZ plane: x east, y up, z south.
    ground.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(east, up, north.clone().negate()),
    );
    scene.add(sun, sun.target, sky, ground);
    if (tilesetUrl !== undefined) attachTiles(tilesetUrl);
  };

  const local = (point: Vec3): THREE.Vector3 => {
    const o = frameOrigin ?? point;
    return new THREE.Vector3(point[0] - o[0], point[1] - o[1], point[2] - o[2]);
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

  /** Drop the triangles of hidden features from a tile mesh's index (original kept aside). */
  const applyHidden = (object: THREE.Object3D) => {
    if (!(object instanceof THREE.Mesh)) return;
    const { meshFeatures, structuralMetadata } = object.userData as TileMetadata;
    const geometry: THREE.BufferGeometry = object.geometry;
    const featureIds = geometry.getAttribute("_feature_id_0");
    const original = keptIndex.get(geometry) ?? geometry.index;
    if (!meshFeatures || !structuralMetadata || !featureIds || !original) return;
    keptIndex.set(geometry, original);
    const table = meshFeatures.getFeatureInfo()[0]?.propertyTable;
    const names = objectidsOf.get(object) ?? new Map<number, string>();
    objectidsOf.set(object, names);
    const objectid = (id: number) => {
      let name = names.get(id);
      if (name === undefined) {
        const row = structuralMetadata.getPropertyTableData([table], [id])[0] as
          | { objectid?: unknown }
          | undefined;
        name = typeof row?.objectid === "string" ? row.objectid : "";
        names.set(id, name);
      }
      return name;
    };
    const keep: number[] = [];
    for (let i = 0; i < original.count; i += 3) {
      if (hidden.has(objectid(featureIds.getX(original.getX(i))))) continue;
      keep.push(original.getX(i), original.getX(i + 1), original.getX(i + 2));
    }
    geometry.setIndex(keep);
  };

  const attachTiles = (url: string) => {
    if (frameOrigin === undefined || tiles !== undefined) return;
    tiles = new TilesRenderer(url);
    tiles.registerPlugin(new ImplicitTilingPlugin());
    tiles.registerPlugin(new GLTFExtensionsPlugin({ metadata: true }));
    tiles.errorTarget = 16;
    tiles.group.position.set(-frameOrigin[0], -frameOrigin[1], -frameOrigin[2]);
    tiles.setCamera(camera);
    tiles.setResolutionFromRenderer(camera, renderer);
    // Tiles leave the scene when out of view and return without reloading: filter both times.
    const filter = (event: { scene?: THREE.Object3D }) => {
      if (hidden.size > 0) event.scene?.traverse(applyHidden);
    };
    tiles.addEventListener("load-model", filter);
    tiles.addEventListener("tile-visibility-change", filter);
    tiles.addEventListener("needs-update", invalidate);
    tiles.addEventListener("needs-render", invalidate);
    tiles.addEventListener("load-root-tileset", () => callbacks.onContextLoading?.(false));
    tiles.addEventListener("load-error", ({ tile }) => {
      if (tile === null) callbacks.onContextLoading?.(false);
    });
    tiles.addEventListener("tiles-load-start", () => callbacks.onContextLoading?.(true));
    tiles.addEventListener("tiles-load-end", () => callbacks.onContextLoading?.(false));
    scene.add(tiles.group);
    callbacks.onContextLoading?.(true);
    invalidate();
  };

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
        ? s.hov
          ? [palette.hoverSelected, HOVER_SELECTED_MIX]
          : [palette.selection, SELECT_MIX]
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
        : n.dot(up) > ROOF_COSINE
          ? palette.roof
          : palette.surface;
      out.set([c.r, c.g, c.b], i);
    }
    return out;
  };

  /** The Earth-centred point under the canvas point: on a shown feature, else on the ground. */
  const pointAt = (clientX: number, clientY: number): Vec3 | undefined => {
    if (frameOrigin === undefined) return undefined;
    const rect = canvas.getBoundingClientRect();
    raycaster.setFromCamera(
      new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      ),
      camera,
    );
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(up, ground.position);
    // Drafts too: a feature shown as its preview is hidden from the model's mesh.
    const shown = [mesh, drafts, ...terrainMeshes].filter((o) => o !== undefined);
    const hit =
      raycaster.intersectObjects(shown, false)[0]?.point ??
      raycaster.ray.intersectPlane(plane, new THREE.Vector3()) ??
      undefined;
    const o = frameOrigin;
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

  /** Plan coordinates (east, north) of a local point, for the snapping cells. */
  const cellOf = (point: THREE.Vector3) =>
    [Math.floor(point.dot(east) / SNAP_CELL), Math.floor(point.dot(north) / SNAP_CELL)] as const;

  /**
   * File every corner of the shown buildings by plan cell, and every facade: the plan line of
   * each wall triangle, told from roofs and grounds by its level normal, not by its class.
   */
  const snapIndex = (data: MeshBatch | undefined, offset: THREE.Vector3 | undefined) => {
    const corners = new Map<string, THREE.Vector3[]>();
    const facades = new Map<string, PlanSegment[]>();
    if (data === undefined || offset === undefined) return { corners, facades };
    const { positions } = data;
    const vertex = (i: number) =>
      new THREE.Vector3(
        positions[3 * i] ?? 0,
        positions[3 * i + 1] ?? 0,
        positions[3 * i + 2] ?? 0,
      ).add(offset);
    for (let i = 0; i < positions.length / 3; i++) {
      const v = vertex(i);
      const key = cellOf(v).join(",");
      const cell = corners.get(key);
      if (cell === undefined) corners.set(key, [v]);
      else cell.push(v);
    }
    for (const facade of facadesOf(data, up.toArray(), (i) => plan(vertex(i)))) {
      const [[x0, y0], [x1, y1]] = facade;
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
          const key = `${i},${j}`;
          const cell = facades.get(key);
          if (cell === undefined) facades.set(key, [facade]);
          else cell.push(facade);
        }
      }
    }
    return { corners, facades };
  };

  /** Facades within `radius` (m) of a plan point, roughly: those filed in the cells around. */
  const facadesNear = ([x, y]: PlanPoint, radius: number): PlanSegment[] => {
    const found = new Set<PlanSegment>();
    const [e, n] = [Math.floor(x / SNAP_CELL), Math.floor(y / SNAP_CELL)];
    const reach = Math.ceil(radius / SNAP_CELL);
    for (let i = e - reach; i <= e + reach; i++) {
      for (let j = n - reach; j <= n + reach; j++) {
        const key = `${i},${j}`;
        for (const facade of facadeCells.get(key) ?? []) found.add(facade);
        for (const facade of draftFacadeCells.get(key) ?? []) found.add(facade);
        for (const edge of mapEdgeCells.get(key) ?? []) found.add(edge);
      }
    }
    return [...found];
  };

  /** Building corners within `radius` (m, in plan) of a local point. */
  const cornersNear = (point: THREE.Vector3, radius: number): THREE.Vector3[] => {
    const [e, n] = cellOf(point);
    const reach = Math.ceil(radius / SNAP_CELL);
    const found: THREE.Vector3[] = [];
    for (let i = e - reach; i <= e + reach; i++) {
      for (let j = n - reach; j <= n + reach; j++) {
        const key = `${i},${j}`;
        found.push(...(cornerCells.get(key) ?? []), ...(draftCornerCells.get(key) ?? []));
      }
    }
    return found;
  };

  /** Vector layers' vertices within `radius` (m, in plan) of a local point: they snap, they do not set the foot. */
  const mapCornersNear = (point: THREE.Vector3, radius: number): THREE.Vector3[] => {
    const [e, n] = cellOf(point);
    const reach = Math.ceil(radius / SNAP_CELL);
    const found: THREE.Vector3[] = [];
    for (let i = e - reach; i <= e + reach; i++) {
      for (let j = n - reach; j <= n + reach; j++)
        found.push(...(mapCornerCells.get(`${i},${j}`) ?? []));
    }
    return found;
  };
  const snapCornersNear = (point: THREE.Vector3, radius: number) => [
    ...cornersNear(point, radius),
    ...mapCornersNear(point, radius),
  ];

  /** Meet the fixed drawing plane, or estimate its height at the foot of nearby geometry. */
  const groundPoint = ({ x, y, shift }: DrawPointer): DrawPoint | undefined => {
    if (frameOrigin === undefined || !ground.visible || partSideDrawing?.state === "loading")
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
      { up, level: level ?? ground.position },
      level === undefined ? { nearby: cornersNear, radius: LOCAL_GROUND_RADIUS } : undefined,
    );
    if (hit === null) return undefined;
    return snapDrawPoint(
      hit,
      { sketch, square: shift, tolerance: snapTolerance(hit) },
      {
        corners: snapCornersNear,
        facades: facadesNear,
        plan,
        place: toLocal,
        guide: () =>
          guideOverlay.snap({
            camera,
            size,
            pointer,
            radius: SNAP_PIXELS,
            occluded: (point) =>
              guideOcclusion(camera, guideRay, [mesh, drafts, ...terrainMeshes], point),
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
      local,
    );

  const partCorner = (hit: PartSideHit): DrawPoint => {
    const level = sketch.length === 0 ? undefined : drawingAnchor;
    const point = level === undefined ? hit.at : toLocal(plan(hit.at), level);
    return { point, snap: "edge", guide: point.distanceTo(hit.at) > 0.02 ? hit.at : undefined };
  };
  /** How far (m) from `point` snapping reaches: SNAP_PIXELS on screen, at its distance. */
  const snapTolerance = (point: THREE.Vector3) =>
    (SNAP_PIXELS *
      2 *
      camera.position.distanceTo(point) *
      Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) /
    canvas.getBoundingClientRect().height;

  /** A local point in plan: metres east and north of the frame origin. */
  const plan = (point: THREE.Vector3): PlanPoint => [point.dot(east), point.dot(north)];

  /** The local point at plan `[x, y]`, at the level of `level`. */
  const toLocal = ([x, y]: PlanPoint, level: THREE.Vector3): THREE.Vector3 => {
    const [e, n] = plan(level);
    return level
      .clone()
      .addScaledVector(east, x - e)
      .addScaledVector(north, y - n);
  };

  /** The edges put down so far, in plan. */
  const drawnEdges = (): PlanSegment[] =>
    sketch.slice(1).map((p, i): PlanSegment => [plan(sketch[i] ?? p), plan(p)]);

  /** Whether the next click gives a rectangle: two corners down in rectangle mode. */
  const onRectangleSide = () => tool === "draw" && rectangle && sketch.length === 2;

  /** The other two corners of the rectangle `pointer` (or a typed `depth`) gives, if any. */
  const rectangleAt = (pointer: THREE.Vector3, depth?: number): THREE.Vector3[] | undefined => {
    const [a, b] = sketch;
    if (!onRectangleSide() || a === undefined || b === undefined) return undefined;
    const from = plan(b);
    return rectangleFrom(plan(a), from, plan(pointer), depth)?.map(([x, y]) =>
      b
        .clone()
        .addScaledVector(east, x - from[0])
        .addScaledVector(north, y - from[1]),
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
      tool === "draw" && cursor !== undefined && crossesOutline(sketch.map(plan), plan(cursor));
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
          text: `${planArea(points.map(plan)).toFixed(1)} m²`,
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
      const at = plan(pointer);
      drawingReferences.showTraces(
        {
          at,
          tolerance: snapTolerance(pointer),
          corners: (radius) => snapCornersNear(pointer, radius).map(plan),
          edges: (radius) => facadesNear(at, radius),
        },
        (point) => toLocal(point, pointer),
      );
    } else drawingReferences.hideTraces();
    invalidate();
  };

  const showGuides = () => {
    const coverage = guideOverlay.show(guides, drawingAnchor?.dot(up), { east, north, up });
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
    const onMap = picked === undefined ? mapFeatureAt(event.clientX, event.clientY) : undefined;
    if (onMap !== undefined && callbacks.onPickMapFeature !== undefined) {
      callbacks.onPickMapFeature(onMap.layer, onMap.index);
    } else if (picked !== undefined && "draft" in picked) callbacks.onPickDraft(picked.draft);
    else callbacks.onPick(picked?.feature, event.shiftKey);
  };
  /** The line of sight under a canvas point, Earth-centred. */
  const rayAt = (clientX: number, clientY: number): PointerRay | undefined => {
    const o = frameOrigin;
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
    const o = frameOrigin;
    if (at === undefined || o === undefined) return undefined;
    const hit = local(at);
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
    const world = earthPoint(corner);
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
  const earthPoint = (point: THREE.Vector3): Vec3 | undefined => {
    const o = frameOrigin;
    return o === undefined ? undefined : [point.x + o[0], point.y + o[1], point.z + o[2]];
  };
  const setDrawingAnchor = (anchor: THREE.Vector3 | undefined, elevation?: number) => {
    if (drawingAnchor === anchor) return;
    drawingAnchor = anchor;
    callbacks.onDrawingPlane?.(anchor === undefined ? undefined : earthPoint(anchor), elevation);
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
        tool === "draw" ? cursor && earthPoint(cursor) : pointAt(event.clientX, event.clientY),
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
    const flat = offset?.addScaledVector(up, -offset.dot(up));
    return flat !== undefined && flat.lengthSq() > 1e-6
      ? flat.normalize()
      : north.clone().negate().addScaledVector(east, 0.6).normalize();
  };

  /** Look at `center` from `distance` metres, keeping the heading the person chose. */
  const frameAt = (center: THREE.Vector3, distance: number, animate: boolean) => {
    const offset = backwards()
      .multiplyScalar(Math.cos(FRAME_PITCH) * distance)
      .addScaledVector(up, Math.sin(FRAME_PITCH) * distance);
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

  /** Lay the ground under the lowest point of the batch, centred on it. */
  const placeGround = (positions: Float32Array, offset: THREE.Vector3, center: THREE.Vector3) => {
    let lowest = Number.POSITIVE_INFINITY;
    const point = new THREE.Vector3();
    for (let i = 0; i < positions.length; i += 3) {
      point.set(positions[i] ?? 0, positions[i + 1] ?? 0, positions[i + 2] ?? 0);
      lowest = Math.min(lowest, point.dot(up));
    }
    const height = lowest + offset.dot(up);
    ground.position.copy(center).addScaledVector(up, height - center.dot(up));
    ground.visible = Number.isFinite(lowest);
  };

  const viewport: Viewport = {
    showFeatures(next) {
      const first = frameOrigin === undefined;
      if (first) {
        establishFrame(next.origin);
        drawTerrain();
        drawMapFeatures();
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
      mesh.position.copy(local(next.origin));
      edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, EDGE_ANGLE), edgeMaterial);
      edges.position.copy(mesh.position);
      scene.add(mesh, edges);
      drawBefore();
      ({ corners: cornerCells, facades: facadeCells } = snapIndex(batch, mesh?.position));
      for (const featureId of marked.keys()) repaint(featureId);
      repaint(selected);
      group = groupIds(groupObjectids);
      for (const featureId of group) repaint(featureId);
      showSelection();

      hidden = new Set(next.features.filter((f) => f.parent === undefined).map((f) => f.objectid));
      tiles?.forEachLoadedModel((model) => model.traverse(applyHidden));
      const sphere = geometry.boundingSphere;
      if (sphere !== null) {
        const center = sphere.center.clone().add(mesh.position);
        placeGround(next.positions, mesh.position, center);
        // Until something is framed, show the whole first area rather than the frame origin.
        if (first) frameAt(center, Math.max(sphere.radius, MIN_FRAME_DISTANCE), false);
      }
      renderer.shadowMap.needsUpdate = sun.castShadow;
      refreshCursor();
      invalidate();
    },

    showContext(url) {
      tilesetUrl = url;
      attachTiles(url);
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
      return frameBox(new THREE.Box3().setFromPoints(corners.map(local)));
    },

    faceWall(wall) {
      facing =
        wall === undefined
          ? undefined
          : { corners: wall.corners.map(local), outwards: new THREE.Vector3(...wall.outwards) };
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
      if (next !== undefined && next.indices.length > 0 && frameOrigin !== undefined) {
        earlier = outline(next.positions, next.indices, local(next.origin));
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
      const height = offset.dot(up);
      const across = offset.addScaledVector(up, -height).length();
      flyTo(
        controls.target.clone(),
        north.clone().multiplyScalar(-across).addScaledVector(up, height),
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
      if (frameOrigin !== undefined) loadPartSideTargets();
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
      const at = plan(cursor);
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
      if (area !== undefined && frameOrigin !== undefined) {
        const centre = local(area.centre);
        // On the ground, the height the shown features stand on.
        centre.addScaledVector(up, ground.position.dot(up) - centre.dot(up));
        const r = area.radius;
        const corners = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([e = 0, n = 0]) =>
          centre
            .clone()
            .addScaledVector(east, e * r)
            .addScaledVector(north, n * r),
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
        up
          .clone()
          .multiplyScalar(distance)
          .addScaledVector(north, -distance * 1e-3),
      );
    },

    showDefect(lines) {
      for (const object of [defectLines, defectCorners]) {
        object.geometry.dispose();
        object.geometry = new THREE.BufferGeometry();
      }
      if (frameOrigin !== undefined && lines.length > 0) {
        const segments = lines.flatMap((line) =>
          line.slice(1).flatMap((to, i) => [local(line[i] as Vec3), local(to)]),
        );
        defectLines.geometry.setFromPoints(segments);
        defectCorners.geometry.setFromPoints(lines.flat().map(local));
        frameBox(new THREE.Box3().setFromPoints(segments));
      }
      invalidate();
    },

    showTerrain(id, batch) {
      if (batch === undefined || batch.indices.length === 0) terrainBatches.delete(id);
      else terrainBatches.set(id, batch);
      drawTerrain();
    },

    showTerrainDetail(id, detail) {
      if (detail === undefined || detail.batch.indices.length === 0) terrainDetails.delete(id);
      else terrainDetails.set(id, detail);
      drawTerrain();
    },

    seeThroughTerrain(ids) {
      seeThroughTerrains = ids;
      drawTerrain();
    },

    showImagery(layers) {
      imagery = layers;
      drawImagery();
    },

    showMapFeatures(layers) {
      mapFeatures = layers;
      drawMapFeatures();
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
      if (frameOrigin !== undefined && lines.length > 0) {
        const segments = lines.flatMap((line) =>
          line.slice(1).flatMap((to, i) => [local(line[i] as Vec3), local(to)]),
        );
        placementLines.geometry.setFromPoints(segments);
        frameBox(new THREE.Box3().setFromPoints(segments));
      }
      invalidate();
    },

    showSketch(points, closed = false) {
      if (tool === "draw" && points.length === 0 && sketch.length > 0 && guides.length === 0)
        setDrawingAnchor(undefined);
      sketch = points.map(local);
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
      if (next !== undefined && next.indices.length > 0 && frameOrigin !== undefined) {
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
        drafts.position.copy(local(next.origin));
        draftEdges = new THREE.LineSegments(
          new THREE.EdgesGeometry(geometry, EDGE_ANGLE),
          edgeMaterial,
        );
        draftEdges.position.copy(drafts.position);
        scene.add(drafts, draftEdges);
        paintDrafts();
      }
      ({ corners: draftCornerCells, facades: draftFacadeCells } = snapIndex(
        draftBatch,
        drafts?.position,
      ));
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
      palette = parse(next);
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
      tiles?.dispose();
      mesh?.geometry.dispose();
      edges?.geometry.dispose();
      drafts?.geometry.dispose();
      draftEdges?.geometry.dispose();
      sketchLine.geometry.dispose();
      sketchCorners.geometry.dispose();
      mapLines.geometry.dispose();
      mapPoints.geometry.dispose();
      for (const texture of textures.values()) texture.dispose();
      drawingReferences.dispose();
      guideOverlay.dispose();
      partOverlay.dispose();
      selectionOutline.dispose();
      hoverOutline.dispose();
      loadingLine.geometry.dispose();
      groundPlane.geometry.dispose();
      grid.geometry.dispose();
      grid.material.dispose();
      sun.dispose();
      for (const m of [
        material,
        edgeMaterial,
        groundMaterial,
        groundShadows,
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

/** Subdivide long grid lines so they clip cleanly when the camera is inside the grid. */
function makeGrid() {
  const half = GRID_SIZE / 2;
  const span = 200;
  const vertices: number[] = [];
  for (let line = -half; line <= half; line += GRID_STEP) {
    for (let start = -half; start < half; start += span) {
      const end = Math.min(start + span, half);
      vertices.push(start, 0, line, end, 0, line, line, 0, start, line, 0, end);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  const material = new THREE.LineBasicMaterial({ depthWrite: false, transparent: true });
  return new THREE.LineSegments(geometry, material);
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

function parse(colors: ViewportColors) {
  return {
    background: new THREE.Color(colors.background),
    ground: new THREE.Color(colors.ground),
    groundLight: new THREE.Color(colors.groundLight),
    sunlight: new THREE.Color(colors.sunlight),
    surface: new THREE.Color(colors.surface),
    roof: new THREE.Color(colors.roof),
    opening: new THREE.Color(colors.opening),
    edge: new THREE.Color(colors.edge),
    grid: new THREE.Color(colors.grid),
    hover: new THREE.Color(colors.hover),
    hoverSelected: new THREE.Color(colors.hoverSelected),
    selection: new THREE.Color(colors.selection),
    terrain: new THREE.Color(colors.terrain),
    error: new THREE.Color(colors.error),
    warning: new THREE.Color(colors.warning),
    info: new THREE.Color(colors.info),
    draft: new THREE.Color(colors.draft),
    snapTarget: new THREE.Color(colors.snapTarget),
    before: new THREE.Color(colors.before),
    reference: new THREE.Color(colors.reference),
  };
}

/**
 * The whole layer's triangles but those within the detail's circle: there the detail is drawn
 * instead. Corners within the radius in 3D are within it seen from above, inside the square the
 * detail covers.
 */
function outsideDetail(
  batch: MeshBatch,
  detail: Pick<TerrainDetail, "centre" | "radius">,
): Uint32Array {
  const [cx, cy, cz] = detail.centre.map((c, i) => c - (batch.origin[i] as number)) as [
    number,
    number,
    number,
  ];
  const r2 = (detail.radius * 0.95) ** 2;
  const p = batch.positions;
  const inside = (v: number) =>
    ((p[v * 3] as number) - cx) ** 2 +
      ((p[v * 3 + 1] as number) - cy) ** 2 +
      ((p[v * 3 + 2] as number) - cz) ** 2 <
    r2;
  const kept: number[] = [];
  const { indices } = batch;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]] as [number, number, number];
    if (!(inside(a) && inside(b) && inside(c))) kept.push(a, b, c);
  }
  return Uint32Array.from(kept);
}
