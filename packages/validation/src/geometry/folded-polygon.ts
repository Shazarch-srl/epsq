import { triangulate, type Vec3 } from "@gromatica/geometry";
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
        const n = cross(a, b, c);
        const length = Math.hypot(...n);
        if (length / 2 < MIN_TRIANGLE_AREA) continue;
        const cos = (n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2]) / length;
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

const cross = (a: Vec3, b: Vec3, c: Vec3): Vec3 => {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};
