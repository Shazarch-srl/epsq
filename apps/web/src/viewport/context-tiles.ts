/**
 * Context tiles (ADR-0009): a 3D Tiles tileset drawn around the model with 3DTilesRendererJS,
 * without the features the model itself draws.
 */
import { TilesRenderer } from "3d-tiles-renderer";
import { GLTFExtensionsPlugin, ImplicitTilingPlugin } from "3d-tiles-renderer/plugins";
import * as THREE from "three";
import type { LocalFrame } from "./local-frame.ts";

/** What GLTFExtensionsPlugin attaches to tile meshes (EXT_mesh_features, EXT_structural_metadata). */
interface TileMetadata {
  readonly meshFeatures?: { getFeatureInfo(): { propertyTable?: number | null }[] };
  readonly structuralMetadata?: {
    getPropertyTableData(tables: (number | null | undefined)[], ids: (number | null)[]): unknown[];
  };
}

export interface ContextTiles {
  /** Show the tileset at `url`; it loads once the frame is set. */
  show(url: string): void;
  /** Load the tileset given, now that the frame is set. */
  establish(): void;
  /** Leave out of the tiles the features with these objectids. */
  hide(objectids: ReadonlySet<string>): void;
  /** Bring the tiles up to date with the camera, before a render. */
  update(): void;
  /** Follow the renderer's new size. */
  resize(): void;
  dispose(): void;
}

/** Context tiles drawn into `scene` for `camera`; `onLoading` says when they load or settle. */
export function createContextTiles(options: {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly frame: LocalFrame;
  readonly invalidate: () => void;
  readonly onLoading: (loading: boolean) => void;
}): ContextTiles {
  const { scene, camera, renderer, frame, invalidate, onLoading } = options;
  let tiles: TilesRenderer | undefined;
  let tilesetUrl: string | undefined;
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

  const attach = (url: string) => {
    if (frame.origin === undefined || tiles !== undefined) return;
    tiles = new TilesRenderer(url);
    tiles.registerPlugin(new ImplicitTilingPlugin());
    tiles.registerPlugin(new GLTFExtensionsPlugin({ metadata: true }));
    tiles.errorTarget = 16;
    tiles.group.position.set(-frame.origin[0], -frame.origin[1], -frame.origin[2]);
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
    tiles.addEventListener("load-root-tileset", () => onLoading(false));
    tiles.addEventListener("load-error", ({ tile }) => {
      if (tile === null) onLoading(false);
    });
    tiles.addEventListener("tiles-load-start", () => onLoading(true));
    tiles.addEventListener("tiles-load-end", () => onLoading(false));
    scene.add(tiles.group);
    onLoading(true);
    invalidate();
  };

  return {
    show(url) {
      tilesetUrl = url;
      attach(url);
    },
    establish() {
      if (tilesetUrl !== undefined) attach(tilesetUrl);
    },
    hide(objectids) {
      hidden = objectids;
      tiles?.forEachLoadedModel((model) => model.traverse(applyHidden));
    },
    update() {
      if (tiles === undefined) return;
      camera.updateMatrixWorld();
      tiles.update();
    },
    resize() {
      tiles?.setResolutionFromRenderer(camera, renderer);
    },
    dispose() {
      tiles?.dispose();
    },
  };
}
