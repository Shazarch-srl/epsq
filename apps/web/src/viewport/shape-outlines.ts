/**
 * Shapes outlined over the view (roadmap R4): faint faces, and edges seen through everything,
 * so where a shape differs from the proposal or the current one shows. The shapes drafts
 * replace are one outline, an earlier version's another.
 */
import * as THREE from "three";
import { trianglesOf } from "./feature-outline.ts";

/** Edges between faces bent more than this (degrees) are drawn as lines. */
const EDGE_ANGLE = 25;
/** Faces of a shape before a change: a hint of volume under its edges. */
const BEFORE_OPACITY = 0.12;

/** One outlined shape; `show` replaces it. */
export interface ShapeOutline {
  /** Outline the triangles `indices` of `positions`, placed at `at`; its buffers are its own. */
  show(positions: Float32Array, indices: Uint32Array, at: THREE.Vector3): void;
  clear(): void;
}

export interface ShapeOutlines {
  /** The shapes drafts replace. */
  readonly before: ShapeOutline;
  /** An earlier version's shape. */
  readonly earlier: ShapeOutline;
  setColor(color: THREE.Color): void;
  dispose(): void;
}

/** Outlines drawn into `scene`, in one colour. */
export function createShapeOutlines(scene: THREE.Scene): ShapeOutlines {
  const faceMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: BEFORE_OPACITY,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const edgeMaterial = new THREE.LineBasicMaterial({ depthTest: false, transparent: true });

  const slot = (): ShapeOutline => {
    let group: THREE.Group | undefined;
    const clear = () => {
      if (group === undefined) return;
      scene.remove(group);
      for (const child of group.children) {
        if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
          child.geometry.dispose();
        }
      }
      group = undefined;
    };
    return {
      show(positions, indices, at) {
        clear();
        const geometry = trianglesOf(positions, indices);
        const lines = new THREE.LineSegments(
          new THREE.EdgesGeometry(geometry, EDGE_ANGLE),
          edgeMaterial,
        );
        lines.renderOrder = 2;
        group = new THREE.Group();
        group.add(new THREE.Mesh(geometry, faceMaterial), lines);
        group.position.copy(at);
        scene.add(group);
      },
      clear,
    };
  };

  return {
    before: slot(),
    earlier: slot(),
    setColor(color) {
      faceMaterial.color.copy(color);
      edgeMaterial.color.copy(color);
    },
    dispose() {
      faceMaterial.dispose();
      edgeMaterial.dispose();
    },
  };
}
