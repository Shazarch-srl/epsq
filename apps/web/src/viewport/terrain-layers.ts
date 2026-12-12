/**
 * Terrain layers in the 3D view (ADR-0021): matte, behind the model's faces where they meet,
 * receiving shadows. A layer's detail near the camera is drawn instead of the whole layer
 * there, a little in front of it.
 */
import type { MeshBatch } from "@epsq/geometry";
import * as THREE from "three";
import { CONTACT_LAYER, type createContactShading } from "./contact-shading.ts";
import type { LocalFrame } from "./local-frame.ts";
import type { createSunPenumbra } from "./sun-penumbra.ts";
import type { TerrainDetail } from "./viewport.ts";

const SEE_THROUGH_OPACITY = 0.45;

/** The triangles, depth offset and opacity factor for an image on a surface. */
export interface DrapeShape {
  readonly indices: Uint32Array;
  readonly offset: number;
  readonly opacityFactor: number;
}

export interface TerrainLayers {
  /** The meshes drawn now, in one array kept for the view's lifetime. */
  readonly meshes: readonly THREE.Mesh[];
  /** Show a layer's whole mesh, or stop showing it (undefined or empty). */
  show(id: string, batch: MeshBatch | undefined): void;
  /** Show a layer's detail, or stop showing it (undefined or empty). */
  showDetail(id: string, detail: TerrainDetail | undefined): void;
  /** Draw the layers `ids` see-through, the others opaque. */
  seeThrough(ids: ReadonlySet<string>): void;
  /** Draw the layers given so far; they wait for the frame the model sets. */
  draw(): void;
  /** How a drape over `batch` lies, when `batch` is a shown layer or its detail. */
  drapeOn(batch: MeshBatch): DrapeShape | undefined;
  setColor(color: THREE.Color): void;
}

/** Terrain layers drawn into `scene`; `onDrawn` follows each draw once the frame is set. */
export function createTerrainLayers(options: {
  readonly scene: THREE.Scene;
  readonly frame: LocalFrame;
  readonly contactShading: ReturnType<typeof createContactShading>;
  readonly sunPenumbra: ReturnType<typeof createSunPenumbra>;
  readonly onDrawn: () => void;
}): TerrainLayers {
  const { scene, frame, contactShading, sunPenumbra, onDrawn } = options;
  const materials = [false, true].flatMap((detail) =>
    [false, true].map(
      (seeThrough) =>
        new THREE.MeshStandardMaterial({
          roughness: 1,
          polygonOffset: true,
          polygonOffsetFactor: detail ? 1 : 2,
          polygonOffsetUnits: detail ? 1 : 2,
          transparent: seeThrough,
          opacity: seeThrough ? SEE_THROUGH_OPACITY : 1,
          depthWrite: !seeThrough,
        }),
    ),
  );
  const material = (detail: boolean, seeThrough: boolean) =>
    materials[(detail ? 2 : 0) + (seeThrough ? 1 : 0)] as THREE.MeshStandardMaterial;
  contactShading.receive(material(false, false));
  contactShading.receive(material(true, false));
  for (const each of materials) sunPenumbra.receive(each);
  const batches = new Map<string, MeshBatch>();
  const details = new Map<string, TerrainDetail>();
  let seeThroughIds: ReadonlySet<string> = new Set();
  const meshes: THREE.Mesh[] = [];

  const draw = () => {
    for (const mesh of meshes) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    meshes.length = 0;
    if (frame.origin === undefined) return;
    const add = (batch: MeshBatch, indices: Uint32Array, material: THREE.MeshStandardMaterial) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(batch.positions, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(batch.normals, 3));
      geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(frame.local(batch.origin));
      mesh.receiveShadow = true;
      if (!material.transparent) mesh.layers.enable(CONTACT_LAYER);
      scene.add(mesh);
      meshes.push(mesh);
    };
    for (const [id, batch] of batches) {
      const seeThrough = seeThroughIds.has(id);
      const detail = details.get(id);
      add(
        batch,
        detail === undefined ? batch.indices : outsideDetail(batch, detail),
        material(false, seeThrough),
      );
      if (detail !== undefined) add(detail.batch, detail.batch.indices, material(true, seeThrough));
    }
    onDrawn();
  };

  return {
    meshes,
    show(id, batch) {
      if (batch === undefined || batch.indices.length === 0) batches.delete(id);
      else batches.set(id, batch);
      draw();
    },
    showDetail(id, detail) {
      if (detail === undefined || detail.batch.indices.length === 0) details.delete(id);
      else details.set(id, detail);
      draw();
    },
    seeThrough(ids) {
      seeThroughIds = ids;
      draw();
    },
    draw,
    drapeOn(batch) {
      for (const [id, layer] of batches) {
        if (layer !== batch) continue;
        const detail = details.get(id);
        return {
          indices: detail === undefined ? layer.indices : outsideDetail(layer, detail),
          offset: 1.5,
          opacityFactor: seeThroughIds.has(id) ? SEE_THROUGH_OPACITY : 1,
        };
      }
      for (const [id, detail] of details) {
        if (detail.batch !== batch) continue;
        return {
          indices: batch.indices,
          offset: 0.5,
          opacityFactor: seeThroughIds.has(id) ? SEE_THROUGH_OPACITY : 1,
        };
      }
      return undefined;
    },
    setColor(color) {
      for (const each of materials) each.color.copy(color);
    },
  };
}

/**
 * The whole layer's triangles but those within the detail's circle: there the detail is drawn
 * instead. Corners within the radius in 3D are within it seen from above, inside the square the
 * detail covers.
 */
export function outsideDetail(
  batch: Pick<MeshBatch, "origin" | "positions" | "indices">,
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
