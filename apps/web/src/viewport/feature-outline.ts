/**
 * Features outlined over the scene (docs/ux/guidelines.md, "Selection"): solid where they are
 * in view; where other surfaces hide them, dashed over a veil, so a building's base, a
 * wall behind another or a part inside a block stays visible. The selection has one outline,
 * what the pointer would select another. It draws the edges of the features' triangles: a
 * surface's outline, a building's creases. The veil is laid once per pixel however many hidden
 * surfaces lie there (a block's far walls, its floor, the closure surfaces between its parts):
 * stacked, it would cover what stands in front with the selection's colour.
 */
import type { MeshBatch } from "@epsq/geometry";
import * as THREE from "three";
import { featureIndices } from "./feature-ranges.ts";

/** Edges meeting at less than this (degrees) are one face's: they are not drawn. */
const EDGE_ANGLE = 25;
/** Dashes in metres along the hidden edges. */
const DASH = 1;
const GAP = 0.6;

/** Features of one drawn mesh: its batch as drawn, their objectids, where it sits. */
export interface OutlinedFeatures {
  readonly batch: Pick<MeshBatch, "features" | "featureIndex" | "indices" | "positions">;
  readonly objectids: ReadonlySet<string>;
  readonly at: THREE.Vector3;
}

/**
 * A geometry of only the triangles `indices` of `positions`: the vertices used are copied, so
 * it owns its buffers.
 */
export function trianglesOf(positions: Float32Array, indices: Uint32Array): THREE.BufferGeometry {
  const used = new Map<number, number>();
  const index = Uint32Array.from(indices, (i) => {
    let next = used.get(i);
    if (next === undefined) {
      next = used.size;
      used.set(i, next);
    }
    return next;
  });
  const compact = new Float32Array(used.size * 3);
  for (const [from, to] of used) compact.set(positions.subarray(from * 3, from * 3 + 3), to * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(compact, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

/**
 * An outline over the scene; `show` replaces it, `show([])` clears it. `veil` is how opaque
 * the fill over its hidden part is; `stencilBit`, a bit of the stencil buffer no other outline
 * uses, marks the pixels it has veiled (the renderer needs a stencil buffer).
 */
export function createFeatureOutline(options: {
  readonly veil: number;
  readonly stencilBit: number;
}) {
  const seen = new THREE.LineBasicMaterial({ transparent: true });
  // Only where something nearer covers it.
  const hidden = new THREE.LineDashedMaterial({
    dashSize: DASH,
    gapSize: GAP,
    transparent: true,
    depthWrite: false,
    depthFunc: THREE.GreaterDepth,
  });
  const hiddenFill = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: options.veil,
    side: THREE.DoubleSide,
    depthWrite: false,
    depthFunc: THREE.GreaterDepth,
    stencilWrite: true,
    stencilRef: options.stencilBit,
    stencilFuncMask: options.stencilBit,
    stencilWriteMask: options.stencilBit,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  });
  const group = new THREE.Group();

  const clear = () => {
    for (const child of group.children) {
      if (child instanceof THREE.LineSegments || child instanceof THREE.Mesh) {
        child.geometry.dispose();
      }
    }
    group.clear();
  };

  return {
    group,
    setColor(color: THREE.Color) {
      seen.color.copy(color);
      hidden.color.copy(color);
      hiddenFill.color.copy(color);
    },
    /** Outline these features and what they contain, in place of the previous ones. */
    show(parts: readonly OutlinedFeatures[]) {
      clear();
      for (const part of parts) {
        const indices = featureIndices(part.batch, part.objectids);
        if (indices.length === 0) continue;
        const triangles = trianglesOf(part.batch.positions, indices);
        const edges = new THREE.EdgesGeometry(triangles, EDGE_ANGLE);
        const solid = new THREE.LineSegments(edges, seen);
        const dashed = new THREE.LineSegments(edges.clone(), hidden);
        dashed.computeLineDistances();
        for (const shown of [new THREE.Mesh(triangles, hiddenFill), solid, dashed]) {
          shown.position.copy(part.at);
          // Over the surfaces and their edges, under the tools' own overlays.
          shown.renderOrder = 2;
          group.add(shown);
        }
      }
    },
    dispose() {
      clear();
      seen.dispose();
      hidden.dispose();
      hiddenFill.dispose();
    },
  };
}
