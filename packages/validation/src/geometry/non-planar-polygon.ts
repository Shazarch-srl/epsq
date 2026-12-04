import { type Polygon, planarityDeviation } from "@gromatica/geometry";
import type { Finding, Rule } from "../rule.ts";

export interface PolygonSubject {
  readonly objectid: string;
  readonly polygons: readonly (Polygon & { readonly id?: string })[];
}

/**
 * Polygons must be planar within a tolerance (val3dity 203, NON_PLANARITY_DISTANCE_PLANE).
 * Polygons without area are left to a dedicated degeneracy rule.
 */
export const nonPlanarPolygon: Rule<PolygonSubject, { readonly toleranceMeters: number }> = {
  id: "geometry.non-planar-polygon",
  version: 1,
  category: "geometry",
  severity: "error",
  title: "Polygon is not planar",
  defaults: { toleranceMeters: 0.01 },
  check(subject, { toleranceMeters }) {
    const findings: Finding[] = [];
    subject.polygons.forEach((polygon, index) => {
      const deviation = planarityDeviation(polygon);
      if (deviation === undefined || deviation <= toleranceMeters) return;
      findings.push({
        ruleId: this.id,
        ruleVersion: this.version,
        severity: this.severity,
        objectid: subject.objectid,
        message: `Surface ${polygon.id ?? `#${index + 1}`} deviates ${deviation.toFixed(3)} m from its plane (tolerance ${toleranceMeters} m). Flatten it or split it into planar parts.`,
        details: {
          val3dityCode: 203,
          polygonIndex: index,
          ...(polygon.id === undefined ? {} : { polygonId: polygon.id }),
          deviationMeters: deviation,
          toleranceMeters,
        },
      });
    });
    return findings;
  },
};
