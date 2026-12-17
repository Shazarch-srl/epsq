/**
 * A wall as people and models tell it apart (ADR-0024): the way it faces and its outline in
 * its own plane, seen from outside, in metres from its left end at the base.
 */
import type { Vec2 } from "./footprint.ts";
import { inWall, type WallFrame } from "./openings.ts";
import { openRing, type Polygon, type Vec3 } from "./planarity.ts";

const COMPASS = [
  "north",
  "north-east",
  "east",
  "south-east",
  "south",
  "south-west",
  "west",
  "north-west",
] as const;

/**
 * The way a wall faces, from its outward normal in the database CRS, whose x runs east and y
 * north (projected CRSs, and longitude and latitude alike).
 */
export function wallFacing(normal: Vec3): (typeof COMPASS)[number] {
  const azimuth = (Math.atan2(normal[0], normal[1]) * 180) / Math.PI;
  return COMPASS[Math.round((azimuth + 360) / 45) % 8] as (typeof COMPASS)[number];
}

/** The wall's corners in its plane, anticlockwise seen from outside, to the centimetre. */
export function wallOutline(frame: WallFrame, polygon: Polygon): Vec2[] {
  // `|| 0` reads -0 as 0, so a corner on the base says 0.
  const round = (m: number) => Math.round(m * 100) / 100 || 0;
  return openRing(polygon.exterior).map((p) => {
    const [u, v] = inWall(frame, p).at;
    return [round(u), round(v)];
  });
}
