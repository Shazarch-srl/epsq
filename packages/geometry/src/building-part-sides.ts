/**
 * The sides of parts' ground polygons, which the part tool's outline snaps to and starts
 * from (ADR-0020).
 */
import { CLASS_OF } from "./building.ts";
import { DISTANCE, polygons } from "./building-parts.ts";
import type { NewFeature } from "./feature-tree.ts";
import type { Vec2 } from "./footprint.ts";
import { openRing, type Vec3 } from "./planarity.ts";

/** A side of a part's ground polygon in the database CRS. */
export interface BuildingPartSide {
  readonly id: string;
  readonly part: string;
  readonly ends: readonly [Vec3, Vec3];
}

/** Read candidate sides from the same ground boundaries used by the footprint snap. */
export function buildingPartSides(parts: readonly NewFeature[]): BuildingPartSide[] {
  const sides: BuildingPartSide[] = [];
  for (const part of parts) {
    for (const { feature: surface } of part.children) {
      if (surface.className !== CLASS_OF.ground) continue;
      for (const polygon of polygons(surface)) {
        const rings = [polygon.exterior, ...(polygon.interiors ?? [])].map(openRing);
        for (const [j, ring] of rings.entries()) {
          for (const [i, a] of ring.entries()) {
            const b = ring[(i + 1) % ring.length];
            if (b === undefined || Math.hypot(b[0] - a[0], b[1] - a[1]) <= DISTANCE) continue;
            sides.push({
              id: `${part.objectid}/${polygon.objectid}/${j}/${i}`,
              part: part.objectid,
              ends: [a, b],
            });
          }
        }
      }
    }
  }
  return sides;
}

/** The point at fraction `t` along the side, in the database CRS. */
export function pointOnBuildingPartSide({ ends: [a, b] }: BuildingPartSide, t: number): Vec3 {
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
}

function partSideFraction({ ends: [a, b] }: BuildingPartSide, point: Vec2): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const along = ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy);
  return Math.max(0, Math.min(1, along));
}

/** Whether a placed vertex can start this side, including at a corner shared by two sides. */
export function buildingPartSideContains(side: BuildingPartSide, point: Vec3): boolean {
  const at = pointOnBuildingPartSide(side, partSideFraction(side, [point[0], point[1]]));
  return Math.hypot(at[0] - point[0], at[1] - point[1], at[2] - point[2]) <= DISTANCE;
}

/** The side's base elevation if horizontal within the building shell's tolerance. */
export function buildingPartSideHeight({ ends: [a, b] }: BuildingPartSide): number | undefined {
  return Math.abs(a[2] - b[2]) <= DISTANCE ? Math.min(a[2], b[2]) : undefined;
}

/** Refine the viewport's snapped point on a part's footprint in the database CRS. */
export function snapBuildingPartCorner(
  point: Vec2,
  neighbours: readonly NewFeature[],
  tolerance = 0.02,
): Vec2 {
  // Repeat the last centimetres of the viewport's tangent-plane snap in the database CRS.
  let nearest = point;
  let distance = tolerance;
  for (const side of buildingPartSides(neighbours)) {
    const [x, y] = pointOnBuildingPartSide(side, partSideFraction(side, point));
    const gap = Math.hypot(x - point[0], y - point[1]);
    if (gap < distance) [nearest, distance] = [[x, y], gap];
  }
  return nearest;
}
