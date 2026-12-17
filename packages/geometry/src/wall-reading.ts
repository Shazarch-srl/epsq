/**
 * A wall as people and models tell it apart (ADR-0024): which walls of a shell take doors and
 * windows, the way each faces and its outline in its own plane, seen from outside, in metres
 * from its left end at the base.
 */
import type { Vec2 } from "./footprint.ts";
import { inWall, type Shell3, type WallFrame, wallFrame } from "./openings.ts";
import { openRing, type Polygon, type Vec3 } from "./planarity.ts";
import { toCentimetre } from "./units.ts";

/** A wall that takes doors and windows: its objectid, its frame and its LoD 2 polygon. */
export interface OpeningWall {
  readonly objectid: string;
  readonly frame: WallFrame;
  readonly polygon: Polygon;
}

/** The walls of `shell` that take doors and windows, in the shell's order. */
export function openingWalls(shell: Shell3): OpeningWall[] {
  return shell.surfaces.flatMap((s) => {
    const framed = wallFrame(s);
    return framed.ok
      ? [{ objectid: s.objectid, frame: framed.frame, polygon: framed.polygon }]
      : [];
  });
}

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
  return openRing(polygon.exterior).map((p) => {
    const [u, v] = inWall(frame, p).at;
    return [toCentimetre(u), toCentimetre(v)];
  });
}
