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
 * AbstractConstructionSurface.fillingSurface): every corner of its polygons lies in the plane
 * of a polygon of the host, on that polygon's outline or the edge of one of its holes. The
 * host may be one polygon with a hole for it, as the opening tool draws, or several polygons
 * that leave a gap around it, as LoD 3 models from BIM often are.
 * No val3dity code: val3dity does not read CityGML semantics.
 */
export const openingOutsideHost: Rule<
  OpeningSubject,
  { readonly planeToleranceMeters: number; readonly snapToleranceMeters: number }
> = {
  id: "geometry.opening-outside-host",
  version: 2,
  category: "geometry",
  severity: "error",
  title: "Opening does not seal a hole in its host surface",
  defaults: { planeToleranceMeters: 0.01, snapToleranceMeters: 0.001 },
  check(subject, { planeToleranceMeters, snapToleranceMeters }) {
    const hosts = subject.hostPolygons.flatMap((host) => {
      const plane = planeOf(host);
      return plane === undefined ? [] : [{ plane, edges: edgesOf(host) }];
    });
    const onHost = (p: Vec3) =>
      hosts.some(
        ({ plane, edges }) =>
          Math.abs(dot(sub(p, plane.point), plane.normal)) <= planeToleranceMeters &&
          edges.some(([a, b]) => toSegment(p, a, b) <= snapToleranceMeters),
      );
    const findings: Finding[] = [];
    subject.polygons.forEach((polygon, index) => {
      if (openRing(polygon.exterior).every(onHost)) return;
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

function edgesOf(polygon: Polygon): (readonly [Vec3, Vec3])[] {
  return [polygon.exterior, ...(polygon.interiors ?? [])].flatMap((r) => {
    const ring = openRing(r);
    return ring.map((a, i) => [a, ring[(i + 1) % ring.length] as Vec3] as const);
  });
}

function toSegment(p: Vec3, a: Vec3, b: Vec3): number {
  const d = sub(b, a);
  const length2 = dot(d, d);
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), d) / length2));
  return distance(p, add(a, scale(d, t)));
}
