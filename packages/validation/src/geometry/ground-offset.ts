/**
 * A feature against the terrain under it (roadmap R6 step 4, ADR-0021). Its lowest height is
 * compared with the terrain's lowest point along the outline it stands on: Berlin's LoD 2
 * buildings and parts stand that way on its DGM1 (median 0.10 m below; 95% between 1.93 m
 * below and 0.13 m above; `cases/berlin-mitte/dgm1/`), so the tolerances leave that spread
 * alone and report the few beyond it.
 */
import type { GeometryTree, NewPolygon, Vec2, Vec3 } from "@epsq/geometry";
import type { Finding, Rule } from "../rule.ts";
import type { Defect } from "./tree.ts";

/** What a terrain layer gives along an outline. */
export interface GroundUnder {
  readonly lowest: number;
  readonly highest: number;
  readonly layer: { readonly name: string; readonly verticalSrid?: number };
}

/** Where a feature stands: its lowest height and the outer rings of its faces lying there. */
export interface Footing {
  readonly objectid: string;
  readonly base: number;
  readonly rings: readonly (readonly Vec3[])[];
}

/** Corners within this of the lowest height lie on it (m). */
const LEVEL = 0.01;

/** A feature's footing; none when no face lies flat at its lowest height (a cone, a point). */
export function footingOf(tree: GeometryTree): Footing | undefined {
  const polygons = new Map<string, NewPolygon>();
  const walk = (feature: GeometryTree): void => {
    for (const { geometry } of feature.geometries)
      for (const p of geometry.polygons) polygons.set(p.objectid, p);
    for (const child of feature.children) walk(child.feature);
  };
  walk(tree);
  let base = Number.POSITIVE_INFINITY;
  for (const p of polygons.values()) for (const [, , z] of p.exterior) base = Math.min(base, z);
  const rings = [...polygons.values()]
    .filter((p) => p.exterior.every(([, , z]) => z - base <= LEVEL))
    .map((p) => p.exterior);
  return rings.length === 0 ? undefined : { objectid: tree.objectid, base, rings };
}

/** A footing's rings seen from above, as the terrain is read along them. */
export const outlinesOf = (footing: Footing): Vec2[][] =>
  footing.rings.map((ring) => ring.map(([x, y]) => [x, y] as const));

/** The terrain's readings along several rings as one: the lowest and highest of them all. */
export function joinGround(
  readings: readonly (GroundUnder | undefined)[],
): GroundUnder | undefined {
  let joined: GroundUnder | undefined;
  for (const r of readings) {
    if (r === undefined) return undefined;
    joined =
      joined === undefined
        ? r
        : {
            lowest: Math.min(joined.lowest, r.lowest),
            highest: Math.max(joined.highest, r.highest),
            layer: r.lowest < joined.lowest ? r.layer : joined.layer,
          };
  }
  return joined;
}

export interface GroundSubject {
  readonly footing: Footing;
  readonly ground: GroundUnder;
}

/**
 * A feature stands on the terrain: its lowest height is neither above the terrain's lowest
 * point along its outline nor below it beyond a tolerance. A warning: the terrain may be the
 * one that is off, or in another vertical datum.
 */
export const groundOffset: Rule<
  GroundSubject,
  { readonly aboveMeters: number; readonly belowMeters: number }
> = {
  id: "geometry.ground-offset",
  version: 1,
  category: "geometry",
  severity: "warning",
  title: "Does not stand on the terrain",
  defaults: { aboveMeters: 0.5, belowMeters: 2 },
  check({ footing, ground }, { aboveMeters, belowMeters }) {
    const offset = footing.base - ground.lowest;
    if (offset <= aboveMeters && offset >= -belowMeters) return [];
    const m = (v: number) => `${v.toFixed(2)} m`;
    const { name, verticalSrid } = ground.layer;
    const datum =
      verticalSrid === undefined ? "of unknown vertical datum" : `in EPSG:${verticalSrid}`;
    const where =
      offset > 0
        ? `stands ${m(offset)} above the terrain “${name}” (tolerance ${m(aboveMeters)})`
        : `is sunk ${m(-offset)} into the terrain “${name}” (tolerance ${m(belowMeters)})`;
    const finding: Finding = {
      ruleId: this.id,
      ruleVersion: this.version,
      severity: this.severity,
      objectid: footing.objectid,
      message: `${footing.objectid} ${where}: its lowest point is at ${m(footing.base)}, the terrain's lowest along its outline at ${m(ground.lowest)}, heights ${datum}. Correct its ground height, or check the terrain.`,
      details: {
        base: round(footing.base),
        lowest: round(ground.lowest),
        highest: round(ground.highest),
        offset: round(offset),
        terrain: name,
        ...(verticalSrid === undefined ? {} : { verticalSrid }),
      },
    };
    return [finding];
  },
};

/** The rule as a defect: the same height on the same terrain is the same defect. */
export function groundDefects(footing: Footing, ground: GroundUnder | undefined): Defect[] {
  if (ground === undefined) return [];
  return groundOffset.check({ footing, ground }, groundOffset.defaults).map((finding) => ({
    finding,
    key: `${finding.ruleId} ${footing.objectid} ${finding.details.base} ${finding.details.lowest}`,
    at: footing.rings.map(closedRing),
  }));
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/** A ring with its first corner repeated at the end, as lines are drawn. */
export const closedRing = (ring: readonly Vec3[]): readonly Vec3[] => {
  const [first, last] = [ring[0], ring.at(-1)];
  return first === undefined || (last !== undefined && first.every((c, i) => c === last[i]))
    ? ring
    : [...ring, first];
};
