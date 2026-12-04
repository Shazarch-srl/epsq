import type { MeshBatch, Vec3 } from "@gromatica/geometry";
import { TilesRenderer } from "3d-tiles-renderer";
import { GLTFExtensionsPlugin, ImplicitTilingPlugin } from "3d-tiles-renderer/plugins";
import * as THREE from "three";
import type { Engine, Pose } from "./bench.ts";
import { classColor } from "./colors.ts";

/** What GLTFExtensionsPlugin attaches to tile meshes (EXT_mesh_features, EXT_structural_metadata). */
interface TileMetadata {
  readonly meshFeatures?: {
    getFeatures(triangle: number, barycoord: THREE.Vector3): (number | null)[];
    getFeatureInfo(): { propertyTable?: number | null }[];
  };
  readonly structuralMetadata?: {
    getPropertyTableData(tables: (number | null | undefined)[], ids: (number | null)[]): unknown[];
  };
}

/**
 * three.js: one indexed mesh in the batch frame; edits update a sub-range of the buffer.
 * Context comes from 3DTilesRendererJS, its group shifted by -origin into the same frame.
 */
export function threeEngine(canvas: HTMLCanvasElement): Engine {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdde3e6);
  const camera = new THREE.PerspectiveCamera(
    45,
    canvas.clientWidth / canvas.clientHeight,
    1,
    20000,
  );
  const raycaster = new THREE.Raycaster();
  let mesh: THREE.Mesh | undefined;
  let batch: MeshBatch | undefined;
  let tiles: TilesRenderer | undefined;
  let tilesIdle = false;
  let hidden: ReadonlySet<string> = new Set();
  const keptIndex = new WeakMap<THREE.BufferGeometry, THREE.BufferAttribute>();
  const objectidsOf = new WeakMap<THREE.Mesh, Map<number, string>>();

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
  let lit = false;

  const light = (origin: Vec3) => {
    if (lit) return;
    lit = true;
    const up = new THREE.Vector3(...origin).normalize();
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.copy(
      up
        .clone()
        .add(new THREE.Vector3(0.3, 0.2, 0))
        .multiplyScalar(1000),
    );
    scene.add(sun, new THREE.AmbientLight(0xffffff, 0.9));
  };

  return {
    name: `three.js r${THREE.REVISION}`,
    async load(b) {
      batch = b;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(b.positions, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(b.normals, 3));
      const colors = new Float32Array(b.classIndex.length * 3);
      for (const [i, cls] of b.classIndex.entries()) {
        colors.set(classColor(b.classes[cls] ?? ""), i * 3);
      }
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      geometry.setIndex(new THREE.BufferAttribute(b.indices, 1));
      geometry.computeBoundingSphere();
      mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
      scene.add(mesh);
      light(b.origin);
    },
    async loadTiles(url, origin) {
      light(origin);
      tiles = new TilesRenderer(url);
      tiles.registerPlugin(new ImplicitTilingPlugin());
      tiles.registerPlugin(new GLTFExtensionsPlugin({ metadata: true }));
      tiles.errorTarget = 16; // pixels, as Cesium's default maximumScreenSpaceError
      tiles.group.position.set(-origin[0], -origin[1], -origin[2]);
      tiles.setCamera(camera);
      tiles.setResolutionFromRenderer(camera, renderer);
      tiles.addEventListener("tiles-load-start", () => {
        tilesIdle = false;
      });
      tiles.addEventListener("tiles-load-end", () => {
        tilesIdle = true;
      });
      // Tiles leave the group when out of view and come back without reloading, so the
      // filter is applied whenever a tile model loads or becomes visible.
      const filter = (event: { scene?: THREE.Object3D }) => {
        if (hidden.size > 0) event.scene?.traverse(applyHidden);
      };
      tiles.addEventListener("load-model", filter);
      tiles.addEventListener("tile-visibility-change", filter);
      scene.add(tiles.group);
    },
    tilesLoaded: () => tilesIdle,
    setPose(pose: Pose) {
      camera.position.set(...pose.position);
      camera.up.set(...pose.up);
      camera.lookAt(
        pose.position[0] + pose.direction[0],
        pose.position[1] + pose.direction[1],
        pose.position[2] + pose.direction[2],
      );
      camera.updateMatrixWorld();
    },
    render() {
      if (tiles !== undefined) {
        tiles.group.updateMatrixWorld();
        tiles.update();
      }
      renderer.render(scene, camera);
    },
    applyEdit(_feature, start, count) {
      const position = mesh?.geometry.getAttribute("position");
      if (!(position instanceof THREE.BufferAttribute)) return;
      position.clearUpdateRanges();
      position.addUpdateRange(start * 3, count * 3);
      position.needsUpdate = true;
    },
    pickCenter() {
      if (mesh === undefined || batch === undefined) return {};
      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      const hit = raycaster.intersectObject(mesh)[0];
      if (hit?.face == null) return {};
      const position: Vec3 = [hit.point.x, hit.point.y, hit.point.z];
      const feature = batch.featureIndex[hit.face.a];
      return feature === undefined ? { position } : { feature, position };
    },
    pickTileObjectId() {
      if (tiles === undefined) return undefined;
      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      const hit = raycaster.intersectObject(tiles.group, true)[0];
      if (hit?.faceIndex == null || hit.barycoord == null) return undefined;
      const { meshFeatures, structuralMetadata } = hit.object.userData as TileMetadata;
      if (meshFeatures === undefined || structuralMetadata === undefined) return undefined;
      const ids = meshFeatures.getFeatures(hit.faceIndex, hit.barycoord);
      const tables = meshFeatures.getFeatureInfo().map((info) => info.propertyTable);
      const row = structuralMetadata.getPropertyTableData(tables, ids)[0] as
        | { objectid?: unknown }
        | undefined;
      return typeof row?.objectid === "string" ? row.objectid : undefined;
    },
    hideInTiles(objectids) {
      hidden = objectids;
      tiles?.forEachLoadedModel((scene) => scene.traverse(applyHidden));
    },
  };
}
