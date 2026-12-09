/**
 * What tells a feature's surfaces apart in a list where they share a class and have no name:
 * the way each faces and its height, such as "faces down · 36.45–37.52 m".
 */
import { type ExistingSurface, type Facing, facingOf } from "@epsq/geometry";

const FACING: Record<Facing, string> = {
  up: "faces up",
  down: "faces down",
  side: "faces sideways",
};

/** Heights closer than this (m) read as one. */
const LEVEL = 0.01;

/** Each surface's facing and height, by objectid; one without area says only its height. */
export function surfaceFacts(surfaces: readonly ExistingSurface[]): Map<string, string> {
  return new Map(
    surfaces.flatMap(({ objectid, rings }) => {
      const heights = rings.flat().map((p) => p[2]);
      if (heights.length === 0) return [];
      const [low, high] = [Math.min(...heights), Math.max(...heights)];
      const height =
        high - low <= LEVEL ? `${low.toFixed(2)} m` : `${low.toFixed(2)}–${high.toFixed(2)} m`;
      const facings = new Set(rings.flatMap((ring) => facingOf(ring) ?? []));
      const [facing] = facings;
      const way =
        facings.size > 1 ? "faces several ways" : facing === undefined ? undefined : FACING[facing];
      return [[objectid, way === undefined ? height : `${way} · ${height}`]];
    }),
  );
}
