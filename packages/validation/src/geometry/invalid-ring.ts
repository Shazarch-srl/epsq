import {
  distance,
  magnitude,
  newellNormal,
  openRing,
  selfIntersection,
  type Vec2,
  type Vec3,
} from "@epsq/geometry";
import type { Finding, Rule } from "../rule.ts";
import type { PolygonSubject } from "./non-planar-polygon.ts";

/**
 * Each ring of a polygon has at least 3 distinct corners (val3dity 101 TOO_FEW_POINTS), no two
 * consecutive corners closer than the snap tolerance (102 CONSECUTIVE_POINTS_SAME), and does
 * not cross or touch itself once projected on its plane, nor lie on one line
 * (104 RING_SELF_INTERSECTION).
 * Codes: https://val3dity.readthedocs.io/develop/errors/
 */
export const invalidRing: Rule<PolygonSubject, { readonly snapToleranceMeters: number }> = {
  id: "geometry.invalid-ring",
  version: 2,
  category: "geometry",
  severity: "error",
  title: "Surface outline is broken",
  defaults: { snapToleranceMeters: 0.001 },
  check(subject, { snapToleranceMeters }) {
    const findings: Finding[] = [];
    subject.polygons.forEach((polygon, polygonIndex) => {
      const name = polygon.id ?? `#${polygonIndex + 1}`;
      const rings = [polygon.exterior, ...(polygon.interiors ?? [])].map(openRing);
      rings.forEach((ring, ringIndex) => {
        const report = (val3dityCode: number, message: string, extra = {}) =>
          findings.push({
            ruleId: this.id,
            ruleVersion: this.version,
            severity: this.severity,
            objectid: subject.objectid,
            message,
            details: {
              val3dityCode,
              polygonIndex,
              ringIndex,
              ...(polygon.id === undefined ? {} : { polygonId: polygon.id }),
              ...extra,
            },
          });
        const where = ringIndex === 0 ? `Surface ${name}` : `Hole ${ringIndex} of surface ${name}`;
        const near = (a: Vec3, b: Vec3) => distance(a, b) < snapToleranceMeters;
        const distinct = ring.filter((p, i) => !ring.slice(0, i).some((q) => near(p, q)));
        if (distinct.length < 3) {
          report(
            101,
            `${where} has fewer than 3 distinct corners, so it has no area. Remove it or redraw it.`,
          );
          return;
        }
        const repeated = ring.findIndex((p, i) => near(p, ring[(i + 1) % ring.length] as Vec3));
        if (repeated >= 0) {
          const next = ((repeated + 1) % ring.length) + 1;
          report(
            102,
            `${where} has corners ${repeated + 1} and ${next} at the same place. Remove one of them.`,
            { corner: repeated },
          );
          return;
        }
        if (ring.length === 3 && inLine(ring as [Vec3, Vec3, Vec3])) {
          report(104, `${where} has its 3 corners on one line, so it has no area. Remove it.`);
          return;
        }
        // Corners at the same place are one point, where the outline touches itself.
        const merged = ring.map((p) => ring.find((q) => near(p, q)) as Vec3); // At least p itself.
        const crossing = selfIntersection(projected(merged));
        if (crossing !== undefined) {
          report(
            104,
            `${where}'s outline crosses or touches itself (edges ${crossing[0] + 1} and ${crossing[1] + 1}). Redraw it so edges meet only at corners.`,
            { edges: crossing },
          );
        }
      });
    });
    return findings;
  },
};

/**
 * Whether a triangle's corners are within a micrometre of one line. No two of its edges are
 * apart, so none can be found to touch, as they are in a longer ring on a line.
 */
function inLine(triangle: readonly [Vec3, Vec3, Vec3]): boolean {
  const [a, b, c] = triangle;
  const longest = Math.max(distance(a, b), distance(b, c), distance(c, a));
  return magnitude(newellNormal(triangle)) <= 1e-6 * longest;
}

/** Axis pairs kept when dropping x, y or z. */
const KEPT = [
  [1, 2],
  [2, 0],
  [0, 1],
] as const;

/** The ring on the axis plane most aligned with its normal, relative to its first corner. */
function projected(ring: readonly Vec3[]): Vec2[] {
  const normal = newellNormal(ring).map(Math.abs);
  const [u, v] = KEPT[normal.indexOf(Math.max(...normal))] ?? KEPT[2];
  const origin = ring[0] as Vec3;
  return ring.map((p): Vec2 => [p[u] - origin[u], p[v] - origin[v]]);
}
