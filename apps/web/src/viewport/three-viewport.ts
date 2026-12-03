import type { MeshBatch, Vec3 } from "@groma/geometry";
import { TilesRenderer } from "3d-tiles-renderer";
import { GLTFExtensionsPlugin, ImplicitTilingPlugin } from "3d-tiles-renderer/plugins";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { type FeatureRange, featureRanges } from "./feature-ranges.ts";
import type { Viewport, ViewportCallbacks, ViewportColors } from "./viewport.ts";

/** What GLTFExtensionsPlugin attaches to tile meshes (EXT_mesh_features, EXT_structural_metadata). */
interface TileMetadata {
  readonly meshFeatures?: { getFeatureInfo(): { propertyTable?: number | null }[] };
  readonly structuralMetadata?: {
    getPropertyTableData(tables: (number | null | undefined)[], ids: (number | null)[]): unknown[];
  };
}

const MIN_FRAME_DISTANCE = 60;
/** Clicks that move further than this (pixels) are drags of the camera, not picks. */
const CLICK_TOLERANCE = 4;
/** The camera counts as stopped after this long without changes. */
const SETTLE_MS = 300;

/**
 * three.js + 3DTilesRendererJS (ADR-0009). Everything is drawn in a local frame centred on
 * the first batch's origin, so float32 positions stay precise; later batches and the tileset
 * are placed relative to it. Renders only when something changed.
 */
export function createThreeViewport(
  canvas: HTMLCanvasElement,
  colors: ViewportColors,
  callbacks: ViewportCallbacks,
): Viewport {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 50_000);
  const raycaster = new THREE.Raycaster();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  let palette = parse(colors);
  scene.background = palette.background;

  let frameOrigin: Vec3 | undefined;
  let controls: OrbitControls | undefined;
  let mesh: THREE.Mesh | undefined;
  let batch: MeshBatch | undefined;
  let ranges = new Map<number, FeatureRange>();
  let selected: number | undefined;
  let tiles: TilesRenderer | undefined;
  let tilesetUrl: string | undefined;
  let hidden: ReadonlySet<string> = new Set();
  const keptIndex = new WeakMap<THREE.BufferGeometry, THREE.BufferAttribute>();
  const objectidsOf = new WeakMap<THREE.Mesh, Map<number, string>>();

  let pending = 0;
  let settle: ReturnType<typeof setTimeout> | undefined;
  const invalidate = () => {
    if (pending === 0) pending = requestAnimationFrame(draw);
  };
  function draw() {
    pending = 0;
    if (tiles !== undefined) {
      camera.updateMatrixWorld();
      tiles.update();
    }
    renderer.render(scene, camera);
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

  /** Fix the local frame and everything that depends on "up" at the first batch. */
  const establishFrame = (origin: Vec3) => {
    frameOrigin = origin;
    const up = new THREE.Vector3(...origin).normalize();
    // OrbitControls reads `up` once, at construction; areas a few km apart differ by < 0.1°.
    camera.up.copy(up);
    controls = new OrbitControls(camera, canvas);
    controls.screenSpacePanning = false;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.listenToKeyEvents(canvas);
    // "end" is not sent for keyboard panning, so a pause in camera changes marks the end.
    controls.addEventListener("change", () => {
      invalidate();
      clearTimeout(settle);
      settle = setTimeout(() => {
        if (frameOrigin === undefined || controls === undefined) return;
        const t = controls.target;
        callbacks.onMoveEnd([t.x + frameOrigin[0], t.y + frameOrigin[1], t.z + frameOrigin[2]]);
      }, SETTLE_MS);
    });
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.copy(
      up
        .clone()
        .add(new THREE.Vector3(0.3, 0.2, 0))
        .multiplyScalar(1000),
    );
    scene.add(sun, new THREE.AmbientLight(0xffffff, 0.9));
    if (tilesetUrl !== undefined) attachTiles(tilesetUrl);
  };

  const local = (point: Vec3): THREE.Vector3 => {
    const o = frameOrigin ?? point;
    return new THREE.Vector3(point[0] - o[0], point[1] - o[1], point[2] - o[2]);
  };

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
    scene.add(tiles.group);
    invalidate();
  };

  const paint = (featureId: number, color: THREE.Color) => {
    const range = ranges.get(featureId);
    const attribute = mesh?.geometry.getAttribute("color");
    if (range === undefined || !(attribute instanceof THREE.BufferAttribute)) return;
    for (let i = range.start; i < range.start + range.count; i++) {
      attribute.setXYZ(i, color.r, color.g, color.b);
    }
    attribute.needsUpdate = true;
  };

  // A click without a drag picks; dragging moves the camera.
  let down: { x: number; y: number } | undefined;
  const onPointerDown = (event: PointerEvent) => {
    down = { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: PointerEvent) => {
    if (down === undefined || event.button !== 0) return;
    const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
    down = undefined;
    if (moved > CLICK_TOLERANCE || mesh === undefined || batch === undefined) return;
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    const face = raycaster.intersectObject(mesh)[0]?.face;
    const index = face == null ? undefined : batch.featureIndex[face.a];
    callbacks.onPick(index === undefined ? undefined : batch.features[index]?.id);
  };
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointerup", onPointerUp);

  /** Look at `center` from the south, `distance` metres away and above it. */
  const lookAt = (center: THREE.Vector3, distance: number) => {
    if (controls === undefined) return;
    const up = camera.up.clone();
    const east = new THREE.Vector3(0, 0, 1).cross(up).normalize();
    const north = up.clone().cross(east);
    camera.position
      .copy(center)
      .addScaledVector(north, -distance * 0.8)
      .addScaledVector(up, distance * 0.6);
    controls.target.copy(center);
    controls.update();
    invalidate();
  };

  return {
    showFeatures(next) {
      const first = frameOrigin === undefined;
      if (first) establishFrame(next.origin);
      if (mesh !== undefined) {
        scene.remove(mesh);
        mesh.geometry.dispose();
      }
      batch = next;
      ranges = featureRanges(next);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(next.positions, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(next.normals, 3));
      const colorArray = new Float32Array(next.positions.length);
      for (let i = 0; i < colorArray.length; i += 3) {
        colorArray.set([palette.surface.r, palette.surface.g, palette.surface.b], i);
      }
      geometry.setAttribute("color", new THREE.BufferAttribute(colorArray, 3));
      geometry.setIndex(new THREE.BufferAttribute(next.indices, 1));
      geometry.computeBoundingSphere();
      mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(local(next.origin));
      scene.add(mesh);
      if (selected !== undefined) paint(selected, palette.selection);

      hidden = new Set(next.features.map((f) => f.objectid));
      tiles?.forEachLoadedModel((model) => model.traverse(applyHidden));
      // Until something is framed, show the whole first area rather than the frame origin.
      const sphere = geometry.boundingSphere;
      if (first && sphere !== null) {
        lookAt(
          sphere.center.clone().add(mesh.position),
          Math.max(sphere.radius, MIN_FRAME_DISTANCE),
        );
      }
      invalidate();
    },

    showContext(url) {
      tilesetUrl = url;
      attachTiles(url);
    },

    select(featureId) {
      if (selected !== undefined) paint(selected, palette.surface);
      selected = featureId;
      if (selected !== undefined) paint(selected, palette.selection);
      invalidate();
    },

    frame(featureId) {
      const range = ranges.get(featureId);
      if (range === undefined || mesh === undefined || batch === undefined || !controls) {
        return false;
      }
      const box = new THREE.Box3();
      const p = batch.positions;
      for (let i = range.start; i < range.start + range.count; i++) {
        box.expandByPoint(new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]));
      }
      box.translate(mesh.position);
      const size = box.getSize(new THREE.Vector3()).length();
      lookAt(box.getCenter(new THREE.Vector3()), Math.max(size * 2, MIN_FRAME_DISTANCE));
      return true;
    },

    setColors(next) {
      palette = parse(next);
      scene.background = palette.background;
      if (batch !== undefined) this.showFeatures(batch);
    },

    dispose() {
      cancelAnimationFrame(pending);
      clearTimeout(settle);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      controls?.dispose();
      tiles?.dispose();
      mesh?.geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}

function parse(colors: ViewportColors) {
  return {
    background: new THREE.Color(colors.background),
    surface: new THREE.Color(colors.surface),
    selection: new THREE.Color(colors.selection),
  };
}
