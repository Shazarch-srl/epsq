import { buildingPartSideContains, pointOnBuildingPartSide, type Vec3 } from "@epsq/geometry";
import type * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import type { PartContactPoint } from "../part-contact.ts";
import { type ScreenPointer, screenSegmentHit } from "./screen-segment.ts";
import type { PartSideTarget } from "./viewport.ts";

export interface PartSideHit extends PartContactPoint {
  readonly at: THREE.Vector3;
  readonly edge: readonly [THREE.Vector3, THREE.Vector3];
}

interface LocalSide {
  readonly side: PartSideTarget["side"];
  readonly edge: PartSideHit["edge"];
}

/** Draw the candidate base side at its stored height while placing a contact. */
export function createPartSideOverlay() {
  const line = new LineSegments2(
    new LineSegmentsGeometry(),
    new LineMaterial({ linewidth: 2.5, transparent: true, depthTest: false, depthWrite: false }),
  );
  line.renderOrder = 10;
  line.frustumCulled = false;
  line.visible = false;
  let sides: LocalSide[] = [];
  let loaded: readonly PartSideTarget[] | undefined;
  let shown: PartSideHit["edge"] | undefined;
  return {
    line,
    setTargets(
      targets: readonly PartSideTarget[] | undefined,
      local: (point: Vec3) => THREE.Vector3,
    ) {
      if (loaded === targets) return;
      loaded = targets;
      sides = (targets ?? []).map(({ side, ends: [a, b] }) => ({
        side,
        edge: [local(a), local(b)],
      }));
    },
    picks(
      view: ScreenPointer & {
        readonly first?: PartContactPoint;
        readonly radius: number;
        readonly occluded: (point: THREE.Vector3) => boolean;
      },
    ): PartSideHit[] {
      return partSideHits(sides, view);
    },
    show(hit: PartSideHit | undefined) {
      if (shown === hit?.edge) return;
      shown = hit?.edge;
      line.visible = shown !== undefined;
      if (shown === undefined) return;
      const [a, b] = shown;
      line.geometry.dispose();
      line.geometry = new LineSegmentsGeometry().setPositions([...a.toArray(), ...b.toArray()]);
    },
    dispose() {
      line.geometry.dispose();
      line.material.dispose();
    },
  };
}

// Two stored heights can be made out separately once their screen distances differ by this much.
const TIE_PIXELS = 3;
const SAME_LEVEL = 0.01;

/** Rank nearby base edges; preserve alternatives where heights coincide on the screen. */
export function partSideHits(
  sides: readonly LocalSide[],
  view: ScreenPointer & {
    readonly first?: PartContactPoint;
    readonly radius: number;
    readonly occluded: (point: THREE.Vector3) => boolean;
  },
): PartSideHit[] {
  const hits = sides.flatMap(({ side, edge }) => {
    const first = view.first;
    if (
      first !== undefined &&
      (side.part !== first.side.part || !buildingPartSideContains(side, first.crs))
    )
      return [];
    const hit = screenSegmentHit(edge[0], edge[1], view);
    return hit !== undefined && hit.distance < view.radius
      ? [{ ...hit, edge, side, crs: pointOnBuildingPartSide(side, hit.fraction) }]
      : [];
  });
  hits.sort((a, b) => a.distance - b.distance);
  const closest = hits[0];
  if (closest === undefined) return [];
  const nearby = hits.filter((hit) => hit.distance <= closest.distance + TIE_PIXELS);
  // An edge behind a roof can be intentional when the user is drawing in top view.
  const primary = nearby.find((hit) => !view.occluded(hit.at)) ?? closest;
  if (view.first !== undefined) return [primary];
  const choices = [primary];
  for (const hit of nearby) {
    if (Math.abs(hit.crs[2] - primary.crs[2]) < SAME_LEVEL) continue;
    if (
      choices.some(
        (choice) =>
          choice.side.part === hit.side.part && Math.abs(choice.crs[2] - hit.crs[2]) < SAME_LEVEL,
      )
    )
      continue;
    choices.push(hit);
  }
  return choices;
}
