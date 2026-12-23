/**
 * The lines of a feature being shaped: its rings, to outline it as it will be stored, and the
 * place on it where a height can be taken hold of.
 */
import type { NewFeature } from "./feature-tree.ts";
import type { Vec3 } from "./planarity.ts";
import { distance } from "./vector.ts";

/** Heights, or lengths, closer than this (m) are the same. */
const SAME = 0.005;

/** The rings of every polygon of a feature and of what it contains. */
export function shapeRings(feature: NewFeature): (readonly Vec3[])[] {
  return [
    ...feature.geometries.flatMap(({ geometry }) =>
      geometry.polygons.flatMap((p) => [p.exterior, ...(p.interiors ?? [])]),
    ),
    ...feature.children.flatMap((child) => shapeRings(child.feature)),
  ];
}

/**
 * Where a feature reaches `elevation`: the middle of its longest edge there (an eaves, a
 * ridge), else a corner there (the top of a pyramid); undefined when nothing is that high.
 */
export function placeAtHeight(feature: NewFeature, elevation: number): Vec3 | undefined {
  const there = (p: Vec3) => Math.abs(p[2] - elevation) <= SAME;
  let longest = 0;
  let place: Vec3 | undefined;
  for (const ring of shapeRings(feature)) {
    for (const [i, b] of ring.entries()) {
      if (!there(b)) continue;
      place ??= b;
      const a = ring[i - 1];
      // Of edges as long as each other the first stays, so the place does not jump about.
      if (a === undefined || !there(a) || distance(a, b) <= longest + SAME) continue;
      longest = distance(a, b);
      place = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, elevation];
    }
  }
  return place;
}
