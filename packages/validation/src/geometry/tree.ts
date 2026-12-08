/**
 * The geometry rules on a feature tree, a new one or one read back from the database, and how
 * a change set's findings are told from defects its features already had (roadmap R5).
 */
import {
  analyseShell,
  FILLING_PROPERTY,
  type GeometryTree,
  type NewPolygon,
  type Vec3,
} from "@epsq/geometry";
import type { Finding } from "../rule.ts";
import { foldedPolygon } from "./folded-polygon.ts";
import { closedRing, footingOf, type GroundUnder, groundDefects } from "./ground-offset.ts";
import { invalidRing } from "./invalid-ring.ts";
import { invalidShell } from "./invalid-shell.ts";
import { nonPlanarPolygon } from "./non-planar-polygon.ts";
import { openingOutsideHost } from "./opening-outside-host.ts";

/** Lines that show where a defect is, in the tree's CRS: rings closed, edges as two points. */
export type DefectLines = readonly (readonly Vec3[])[];

/** A finding and what makes it the same defect in another version of the tree. */
export interface Defect {
  readonly finding: Finding;
  /** Rule, val3dity code and the polygon's corners to the millimetre, or the solid's feature. */
  readonly key: string;
  /** The polygon's rings, the shell's open or overused edges, or the faces flipped. */
  readonly at: DefectLines;
}

/**
 * Every geometry rule on `tree`. Children first, so a polygon a solid shares with a boundary
 * surface is reported once, on the surface.
 */
export function geometryDefects(tree: GeometryTree): Defect[] {
  return defectsIn(tree, new Set());
}

function defectsIn(feature: GeometryTree, seen: Set<string>): Defect[] {
  const defects = feature.children.flatMap((c) => defectsIn(c.feature, seen));
  const hostPolygons = feature.geometries.flatMap((g) => g.geometry.polygons);
  for (const { property, feature: opening } of feature.children) {
    if (property !== FILLING_PROPERTY) continue;
    const polygons = opening.geometries.flatMap((g) => g.geometry.polygons);
    const subject = { objectid: opening.objectid, polygons, host: feature.objectid, hostPolygons };
    defects.push(
      ...openingOutsideHost.check(subject, openingOutsideHost.defaults).map((finding) => {
        const polygon = polygons[Number(finding.details.polygonIndex)];
        const at = polygon === undefined ? [] : rings(polygon);
        return { finding, key: `${finding.ruleId} ${opening.objectid}`, at };
      }),
    );
  }
  for (const { geometry } of feature.geometries) {
    const polygons = geometry.polygons.map((p) => ({ ...p, id: p.objectid }));
    const byId = new Map(polygons.map((p) => [p.id, p]));
    const fresh = polygons.filter((p) => !seen.has(p.id));
    for (const p of fresh) seen.add(p.id);
    const keyed = (finding: Finding): Defect => {
      const polygon = byId.get(String(finding.details.polygonId));
      const where = polygon === undefined ? feature.objectid : corners(polygon);
      const key = `${finding.ruleId} ${finding.details.val3dityCode} ${where}`;
      return { finding, key, at: polygon === undefined ? shellLines(finding) : rings(polygon) };
    };
    const shellLines = (finding: Finding): DefectLines => {
      const { val3dityCode, polygonIndexes } = finding.details;
      if (Array.isArray(polygonIndexes)) {
        return polygonIndexes.flatMap((i) => (polygons[i] === undefined ? [] : rings(polygons[i])));
      }
      if (val3dityCode !== 302 && val3dityCode !== 303) return [];
      // The rule counts these edges; the view needs where they are.
      const { edgesAt } = analyseShell(polygons, invalidShell.defaults.snapToleranceMeters);
      return val3dityCode === 302 ? edgesAt.holes : edgesAt.nonManifold;
    };
    const subject = { objectid: feature.objectid, polygons: fresh };
    const broken = invalidRing.check(subject, invalidRing.defaults);
    const sound = {
      ...subject,
      polygons: fresh.filter((_, i) => !broken.some((f) => f.details.polygonIndex === i)),
    };
    defects.push(
      ...[
        ...broken,
        ...nonPlanarPolygon.check(sound, nonPlanarPolygon.defaults),
        ...foldedPolygon.check(sound, foldedPolygon.defaults),
      ].map(keyed),
    );
    if (geometry.type === "Solid") {
      const shell = { objectid: feature.objectid, solidId: geometry.objectid, polygons };
      defects.push(...invalidShell.check(shell, invalidShell.defaults).map(keyed));
    }
  }
  return defects;
}

/** A polygon's rings, each closed. */
function rings(polygon: NewPolygon): DefectLines {
  return [polygon.exterior, ...(polygon.interiors ?? [])].map(closedRing);
}

/** A polygon's corners to the millimetre, in no order: ids and start points may differ. */
function corners(polygon: NewPolygon): string {
  const points = [polygon.exterior, ...(polygon.interiors ?? [])]
    .flat()
    .map((p) => p.map((c) => Math.round(c * 1000)).join(","));
  return [...new Set(points)].sort().join(";");
}

/**
 * The findings of `defects`, those that `before` already had marked as such: a note that the
 * change did not cause them, which never blocks a commit (`isBlocking`).
 */
export function markAlreadyThere(defects: readonly Defect[], before: readonly Defect[]): Finding[] {
  const known = new Set(before.map((d) => d.key));
  return defects.map(({ finding, key }) =>
    known.has(key)
      ? {
          ...finding,
          severity: "info",
          message: `Already in the data before this change: ${finding.message}`,
          details: { ...finding.details, alreadyThere: true },
        }
      : finding,
  );
}

/** A defect found in what is stored, with where it is. */
export type LocatedFinding = Finding & { readonly at: DefectLines };

/** What the geometry rules find in a feature as it is stored, and how many polygons they read. */
export interface GeometryCheck {
  readonly polygons: number;
  readonly findings: readonly LocatedFinding[];
}

/**
 * The geometry rules on a tree read back from the database: defects already in the data.
 * With the terrain along its footing, also whether it stands on it (R6).
 */
export function checkGeometry(tree: GeometryTree, ground?: GroundUnder): GeometryCheck {
  const ids = new Set<string>();
  const count = (feature: GeometryTree): void => {
    for (const { geometry } of feature.geometries)
      for (const p of geometry.polygons) ids.add(p.objectid);
    for (const child of feature.children) count(child.feature);
  };
  count(tree);
  return {
    polygons: ids.size,
    findings: [...geometryDefects(tree), ...groundDefectsOf(tree, ground)].map(
      ({ finding, at }) => ({ ...finding, at }),
    ),
  };
}

/** The ground rule on a tree whose footing the terrain was read along. */
export function groundDefectsOf(tree: GeometryTree, ground: GroundUnder | undefined): Defect[] {
  const footing = footingOf(tree);
  return footing === undefined ? [] : groundDefects(footing, ground);
}
