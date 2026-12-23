/**
 * Openings read from a photo of their wall (ADR-0037). Points of the wall matched in the photo
 * give the map between the wall's plane and the photo's pixels, as they place a facade photo
 * (ADR-0022), so a photo taken at an angle is rectified; each opening's corners in the photo
 * then come back onto the wall as a rectangle in metres, for the opening tool (ADR-0024).
 */
import type { Vec2 } from "./footprint.ts";
import {
  applyImageMap,
  fitImageMap,
  type ImageMap,
  invertImageMap,
  type MatchedPoint,
  residuals,
} from "./image-map.ts";
import type { Opening, OpeningKind } from "./openings.ts";
import { toCentimetre } from "./units.ts";

/** An opening as seen in the photo: its four corners, in pixels, in any order. */
export interface PhotoOpening {
  readonly kind: OpeningKind;
  readonly corners: readonly Vec2[];
}

/** An opening's place and size on its wall, in metres, as the opening tool takes it. */
export type PlacedOpening = Omit<Opening, "objectid">;

/** How far (m) a matched point may lie from where the fit of all of them puts it. */
const PHOTO_TOLERANCE = 0.25;
/** An opening whose bottom is this close (m) to the wall's base stands on it. */
const ON_BASE = 0.1;

/**
 * The openings the photo shows, on the wall's plane; or why the points cannot place them,
 * such as points that disagree, which five or more can show.
 */
export function openingsFromPhoto(input: {
  readonly points: readonly MatchedPoint[];
  readonly openings: readonly PhotoOpening[];
}):
  | { readonly ok: true; readonly openings: PlacedOpening[] }
  | { readonly ok: false; readonly problem: string } {
  const { points, openings } = input;
  const placing = wallPhotoMap(points);
  if (!placing.ok) return placing;
  const placed: PlacedOpening[] = [];
  for (const [i, opening] of openings.entries()) {
    const onWall = opening.corners.map((c) => applyImageMap(placing.back, c));
    if (opening.corners.length !== 4 || !onWall.every((p) => p !== undefined)) {
      return refuse(`Opening ${i + 1}: give its four corners in the photo.`);
    }
    placed.push({ kind: opening.kind, ...rectangle(onWall) });
  }
  return { ok: true, openings: placed };
}

/**
 * The map from the wall's plane to the photo's pixels its matched points give, and the one
 * `back`; or why they cannot place it, such as points that disagree, which five or more can show.
 */
export function wallPhotoMap(
  points: readonly MatchedPoint[],
):
  | { readonly ok: true; readonly map: ImageMap; readonly back: ImageMap }
  | { readonly ok: false; readonly problem: string } {
  if (points.length < 4) {
    return refuse("Match at least four points of the wall in the photo, such as its corners.");
  }
  const map = fitImageMap(points);
  const back = map === undefined ? undefined : invertImageMap(map);
  if (map === undefined || back === undefined) {
    return refuse("The matched points cannot be on one wall: three or more of them are in a line.");
  }
  // Past four points the fit is checked: points misread in the photo do not agree.
  const off = residuals(map, points);
  const worst = off.indexOf(Math.max(...off));
  if ((off[worst] ?? 0) > PHOTO_TOLERANCE) {
    return refuse(
      `The matched points disagree by up to ${metres(off[worst] ?? 0)} on the wall (point ` +
        `${worst + 1}): check that each is the wall point it says.`,
    );
  }
  return { ok: true, map, back };
}

/** The rectangle four corners on the wall come closest to, to the centimetre. */
function rectangle(corners: readonly Vec2[]) {
  const pair = (values: number[], high: boolean) => {
    const sorted = [...values].sort((a, b) => a - b);
    const [a = 0, b = 0] = high ? sorted.slice(-2) : sorted;
    return (a + b) / 2;
  };
  const us = corners.map((p) => p[0]);
  const vs = corners.map((p) => p[1]);
  const [left, right] = [pair(us, false), pair(us, true)];
  const [bottom, top] = [pair(vs, false), pair(vs, true)];
  const sill = bottom < ON_BASE ? 0 : toCentimetre(bottom);
  return {
    offset: toCentimetre(left),
    sill,
    width: toCentimetre(right - left),
    height: toCentimetre(top - sill),
  };
}

const metres = (m: number) => `${m.toFixed(2)} m`;
const refuse = (problem: string) => ({ ok: false as const, problem });
