import {
  add,
  distance,
  dot,
  magnitude,
  newellNormal,
  openRing,
  type Polygon,
  scale,
  sub,
  unit,
  type Vec3,
} from "@epsq/geometry";
import type { Finding, Rule } from "../rule.ts";

export interface OpeningSubject {
  /** The opening: a filling surface (ADR-0024). */
  readonly objectid: string;
  readonly polygons: readonly (Polygon & { readonly id?: string })[];
  /** The surface it fills an opening of. */
  readonly host: string;
  readonly hostPolygons: readonly Polygon[];
}

/**
 * A filling surface seals an opening of its host surface (OGC 20-010, Construction module,
 * AbstractConstructionSurface.fillingSurface): each of its polygons lies in the plane of one of
 * the host's polygons, every corner on that polygon's outline or the edge of one of its holes.
 * No val3dity code: val3dity does not read CityGML semantics.
 */
export const openingOutsideHost: Rule<
  OpeningSubject,
  { readonly planeToleranceMeters: number; readonly snapToleranceMeters: number }
> = {
  id: "geometry.opening-outside-host",
  version: 1,
  category: "geometry",
  severity: "error",
  title: "Opening does not seal a hole in its host surface",
  defaults: { planeToleranceMeters: 0.01, snapToleranceMeters: 0.001 },
  check(subject, { planeToleranceMeters, snapToleranceMeters }) {
    const findings: Finding[] = [];
    subject.polygons.forEach((polygon, index) => {
      const corners = openRing(polygon.exterior);
      const sealed = subject.hostPolygons.some((host) => {
        const plane = planeOf(host);
        if (plane === undefined) return false;
        const edges = [host.exterior, ...(host.interiors ?? [])].flatMap((r) => {
          const ring = openRing(r);
          return ring.map((a, i) => [a, ring[(i + 1) % ring.length] as Vec3] as const);
        });
        return corners.every(
          (p) =>
            Math.abs(dot(sub(p, plane.point), plane.normal)) <= planeToleranceMeters &&
            edges.some(([a, b]) => toSegment(p, a, b) <= snapToleranceMeters),
        );
      });
      if (sealed) return;
      findings.push({
        ruleId: this.id,
        ruleVersion: this.version,
        severity: this.severity,
        objectid: subject.objectid,
        message: `Opening ${subject.objectid} does not fit a hole in ${subject.host}: its corners must lie on the wall's plane, on the edge of the hole it seals. Place it again with the opening tool.`,
        details: {
          host: subject.host,
          polygonIndex: index,
          ...(polygon.id === undefined ? {} : { polygonId: polygon.id }),
        },
      });
    });
    return findings;
  },
};

function planeOf(polygon: Polygon): { point: Vec3; normal: Vec3 } | undefined {
  const n = newellNormal(polygon.exterior);
  const point = polygon.exterior[0];
  if (magnitude(n) === 0 || point === undefined) return undefined;
  return { point, normal: unit(n) };
}

function toSegment(p: Vec3, a: Vec3, b: Vec3): number {
  const d = sub(b, a);
  const length2 = dot(d, d);
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), d) / length2));
  return distance(p, add(a, scale(d, t)));
}
