/**
 * What lies under a point of the canvas: the feature a click selects there (at the level
 * `levelOf` gives), what Alt+click reaches behind it, a draft, or the point and line of sight
 * a tool asks for.
 */
import type { MeshBatch, Vec3 } from "@epsq/geometry";
import * as THREE from "three";
import { levelOf, nextBehind } from "./feature-ranges.ts";
import type { LocalFrame } from "./local-frame.ts";
import type { PickedFeature, PointerRay } from "./viewport.ts";

/** What a click found: a feature of the model, or a draft by objectid. */
export type Picked = { readonly feature: PickedFeature } | { readonly draft: string };

/** What is shown and selected now, as picking reads it. */
export interface PickState {
  readonly mesh: THREE.Mesh | undefined;
  readonly batch: MeshBatch | undefined;
  readonly drafts: THREE.Mesh | undefined;
  readonly draftBatch: MeshBatch | undefined;
  /** Batch index of each FEATURE id of the model, at every level. */
  readonly indexOf: ReadonlyMap<number, number>;
  readonly selected: number | undefined;
  readonly group: ReadonlySet<number>;
  readonly selectedDraft: string | undefined;
}

export interface FeaturePicking {
  /** What is under a client point: a feature at the level a click selects there, or a draft. */
  pick(
    clientX: number,
    clientY: number,
    how: { readonly deep: boolean; readonly further: boolean },
  ): Picked | undefined;
  /** What a click would select under a client point, drafts aside: what hover shows. */
  pickFeature(clientX: number, clientY: number, deep: boolean): PickedFeature | undefined;
  /**
   * What Alt+click selects under a client point: along the line of sight, back faces
   * included, each hit at the level a click there selects (`levelOf`, one level into the
   * selection), the one `nextBehind` says; drafts aside.
   */
  pickBehind(clientX: number, clientY: number, deep: boolean): PickedFeature | undefined;
  /** The Earth-centred point under a client point: on a shown feature, else on the ground. */
  pointAt(clientX: number, clientY: number): Vec3 | undefined;
  /** The line of sight under a client point, Earth-centred. */
  rayAt(clientX: number, clientY: number): PointerRay | undefined;
  /** The point under a client point, at the nearest corner that snaps within reach. */
  snappedPointAt(clientX: number, clientY: number): Vec3 | undefined;
}

/** Picking on `canvas` through `camera`, with the shared `raycaster`. */
export function createFeaturePicking(options: {
  readonly canvas: HTMLCanvasElement;
  readonly camera: THREE.Camera;
  readonly raycaster: THREE.Raycaster;
  readonly frame: LocalFrame;
  /** The model's material: Alt+click sees its faces from behind too. */
  readonly material: THREE.Material;
  readonly ground: THREE.Object3D;
  readonly terrainMeshes: () => readonly THREE.Mesh[];
  readonly state: () => PickState;
  readonly snapTolerance: (point: THREE.Vector3) => number;
  readonly snapCornersNear: (point: THREE.Vector3, radius: number) => THREE.Vector3[];
}): FeaturePicking {
  const { canvas, camera, raycaster, frame, material, ground, state } = options;

  /** Aim the raycaster along the line of sight under a client point. */
  const aim = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
  };
  /** Clicks pick at the level of what is selected, one feature or a group of them. */
  const selectionLevel = ({ selected, group, indexOf }: PickState) =>
    selected !== undefined
      ? indexOf.get(selected)
      : [...group].flatMap((id) => indexOf.get(id) ?? []);

  const pick: FeaturePicking["pick"] = (clientX, clientY, how) => {
    const now = state();
    const { mesh, batch, drafts, draftBatch, indexOf, selected, selectedDraft } = now;
    aim(clientX, clientY);
    // The nearest hit wins: a draft standing in front of a building is the one clicked.
    const hits = raycaster.intersectObjects([mesh, drafts].filter((o) => o !== undefined));
    const hit = hits[0];
    const from = hit?.object === drafts ? draftBatch : batch;
    const owner = hit?.face == null ? undefined : from?.featureIndex[hit.face.a];
    const reference = selectionLevel(now);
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

  const pointAt = (clientX: number, clientY: number): Vec3 | undefined => {
    if (frame.origin === undefined) return undefined;
    const { mesh, drafts } = state();
    aim(clientX, clientY);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(frame.up, ground.position);
    // Drafts too: a feature shown as its preview is hidden from the model's mesh.
    const shown = [mesh, drafts, ...options.terrainMeshes()].filter((o) => o !== undefined);
    const hit =
      raycaster.intersectObjects(shown, false)[0]?.point ??
      raycaster.ray.intersectPlane(plane, new THREE.Vector3()) ??
      undefined;
    return hit === undefined ? undefined : frame.earth(hit);
  };

  return {
    pick,
    pickFeature(clientX, clientY, deep) {
      const picked = pick(clientX, clientY, { deep, further: true });
      return picked !== undefined && "feature" in picked ? picked.feature : undefined;
    },
    pickBehind(clientX, clientY, deep) {
      const now = state();
      const { mesh, batch, indexOf, selected } = now;
      if (batch === undefined || mesh === undefined) return undefined;
      aim(clientX, clientY);
      // A surface seen from behind, such as a deck's underside from above, is still on the line.
      const side = material.side;
      material.side = THREE.DoubleSide;
      const hits = raycaster.intersectObject(mesh, false);
      material.side = side;
      const reference = selectionLevel(now);
      const along = hits.flatMap((hit) => {
        const owner = hit.face == null ? undefined : batch.featureIndex[hit.face.a];
        return owner === undefined
          ? []
          : [levelOf(batch, owner, reference, { deep, further: true })];
      });
      const index = nextBehind(along, selected === undefined ? undefined : indexOf.get(selected));
      return index === undefined ? undefined : batch.features[index];
    },
    pointAt,
    rayAt(clientX, clientY) {
      const o = frame.origin;
      if (o === undefined) return undefined;
      aim(clientX, clientY);
      const { origin, direction } = raycaster.ray;
      return {
        origin: [origin.x + o[0], origin.y + o[1], origin.z + o[2]],
        direction: [direction.x, direction.y, direction.z],
        snap: options.snapTolerance(origin.clone().add(direction)),
      };
    },
    snappedPointAt(clientX, clientY) {
      const at = pointAt(clientX, clientY);
      if (at === undefined || frame.origin === undefined) return undefined;
      const hit = frame.local(at);
      const tolerance = options.snapTolerance(hit);
      let best = hit;
      let bestDistance = tolerance;
      for (const v of options.snapCornersNear(hit, tolerance)) {
        const d = v.distanceTo(hit);
        if (d < bestDistance) [best, bestDistance] = [v, d];
      }
      return frame.earth(best);
    },
  };
}
