/**
 * Imagery map layers in the 3D view (ADR-0022): each drape over the terrain, a plane or a wall,
 * unlit, as photographed; the bottom layer first, over the terrain and the model's faces, under
 * the overlays.
 */
import * as THREE from "three";
import type { LocalFrame } from "./local-frame.ts";
import type { DrapeShape, TerrainLayers } from "./terrain-layers.ts";
import { outsideDetail } from "./terrain-layers.ts";
import type { Drape, ImageryLayer } from "./viewport.ts";

export interface ImageryLayers {
  /** Show these layers, bottom first, in place of those shown. */
  show(layers: readonly ImageryLayer[]): void;
  /** Draw the layers again, over the terrain as it is drawn now. */
  draw(): void;
  dispose(): void;
}

/** Imagery drawn into `scene` over `terrain`; `invalidate` asks for a frame. */
export function createImageryLayers(options: {
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly frame: LocalFrame;
  readonly terrain: TerrainLayers;
  readonly invalidate: () => void;
}): ImageryLayers {
  const { scene, renderer, frame, terrain, invalidate } = options;
  let imagery: readonly ImageryLayer[] = [];
  const meshes: THREE.Mesh[] = [];
  const textures = new Map<HTMLCanvasElement, THREE.CanvasTexture>();

  /** Draw over the underlying surface, following its see-through setting when it is terrain. */
  const drapeShape = (drape: Drape, drapes: readonly Drape[]): DrapeShape => {
    const onTerrain = terrain.drapeOn(drape.batch);
    if (onTerrain !== undefined) return onTerrain;
    const finer =
      drape.within === undefined ? drapes.find((d) => d.within !== undefined) : undefined;
    return {
      indices:
        finer?.within === undefined
          ? drape.batch.indices
          : outsideDetail(drape.batch, finer.within),
      offset: -1,
      opacityFactor: 1,
    };
  };

  const draw = () => {
    for (const mesh of meshes) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    meshes.length = 0;
    const used = new Set<HTMLCanvasElement>();
    if (frame.origin !== undefined) {
      imagery.forEach((layer, order) => {
        for (const drape of layer.drapes) {
          // A drape must give every vertex its place in the image.
          if (drape.uvs.length / 2 !== drape.batch.positions.length / 3) continue;
          const { indices, offset, opacityFactor } = drapeShape(drape, layer.drapes);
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
              opacity: layer.opacity * opacityFactor,
              depthWrite: false,
              side: THREE.DoubleSide,
              polygonOffset: true,
              polygonOffsetFactor: offset,
              polygonOffsetUnits: offset,
            }),
          );
          mesh.position.copy(frame.local(drape.batch.origin));
          mesh.renderOrder = 1 + order;
          scene.add(mesh);
          meshes.push(mesh);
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

  return {
    show(layers) {
      imagery = layers;
      draw();
    },
    draw,
    dispose() {
      for (const texture of textures.values()) texture.dispose();
    },
  };
}
