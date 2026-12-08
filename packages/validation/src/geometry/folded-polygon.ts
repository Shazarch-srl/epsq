import { cross, dot, magnitude, sub, triangulate, type Vec3 } from "@epsq/geometry";
import type { Finding, Rule } from "../rule.ts";
import type { PolygonSubject } from "./non-planar-polygon.ts";

/** Triangles smaller than this (m²) have no meaningful direction and are skipped. */
const MIN_TRIANGLE_AREA = 1e-6;

/**
 * A polygon is not folded: the normals of its triangles stay within a tolerance of the
 * polygon's normal (val3dity 204 NON_PLANAR_POLYGON_NORMALS_DEVIATION). This catches folds
 * whose corners are all within the 203 distance tolerance.
 * Codes: https://val3dity.readthedocs.io/develop/errors/
 */
export const foldedPolygon: Rule<PolygonSubject, { readonly toleranceDegrees: number }> = {
  id: "geometry.folded-polygon",
  version: 1,
  category: "geometry",
  severity: "error",
  title: "Surface is folded",
  defaults: { toleranceDegrees: 20 },
  check(subject, { toleranceDegrees }) {
    const findings: Finding[] = [];
    subject.polygons.forEach((polygon, polygonIndex) => {
      const { vertices, indices, normal } = triangulate(polygon);
      if (normal === undefined) return;
      let worst = 0;
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => vertices[indices[i + k] as number] as Vec3) as [
          Vec3,
          Vec3,
          Vec3,
        ];
        const n = cross(sub(b, a), sub(c, a));
        const length = magnitude(n);
        if (length / 2 < MIN_TRIANGLE_AREA) continue;
        const cos = dot(n, normal) / length;
        worst = Math.max(worst, (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI);
      }
      if (worst <= toleranceDegrees) return;
      const name = polygon.id ?? `#${polygonIndex + 1}`;
      findings.push({
        ruleId: this.id,
        ruleVersion: this.version,
        severity: this.severity,
        objectid: subject.objectid,
        message: `Surface ${name} is folded: parts of it face ${worst.toFixed(0)}° apart (tolerance ${toleranceDegrees}°). Split it into flat parts.`,
        details: {
          val3dityCode: 204,
          polygonIndex,
          ...(polygon.id === undefined ? {} : { polygonId: polygon.id }),
          deviationDegrees: worst,
          toleranceDegrees,
        },
      });
    });
    return findings;
  },
};
