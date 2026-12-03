import { type ChangeSet, collectCreations, collectEdits, type NewFeature } from "@groma/core";
import type { Registry } from "@groma/schema";
import { foldedPolygon } from "./geometry/folded-polygon.ts";
import { invalidRing } from "./geometry/invalid-ring.ts";
import { invalidShell } from "./geometry/invalid-shell.ts";
import { nonPlanarPolygon } from "./geometry/non-planar-polygon.ts";
import { changeSetSource } from "./provenance/change-set-source.ts";
import type { Finding } from "./rule.ts";
import { codelistValue } from "./semantic/codelist-value.ts";
import { propertyValue } from "./semantic/property-value.ts";

/**
 * Every rule that applies to a change set's edits, as run on the server before commit.
 * `classOf` gives the class of each edited feature's current version; missing ones are no
 * longer current and are reported. Features created in the change set have the class they
 * are created with, and their geometry is checked (val3dity-aligned rules).
 */
export function validateChangeSet(
  registry: Registry,
  changeSet: ChangeSet,
  classOf: ReadonlyMap<string, string>,
): Finding[] {
  const findings = changeSetSource.check(changeSet, changeSetSource.defaults);
  const creations = [...collectCreations(changeSet.operations).values()];
  const created = new Map(creations.flatMap(classesIn));
  for (const root of creations) findings.push(...geometryFindings(root, new Set()));
  for (const [objectid, properties] of collectEdits(changeSet.operations)) {
    const className = created.get(objectid) ?? classOf.get(objectid);
    if (className === undefined) {
      findings.push({
        ruleId: FEATURE_CURRENT,
        ruleVersion: 1,
        severity: "error",
        objectid,
        message: `Feature ${objectid} no longer has a current version. Remove it from this change set.`,
        details: {},
      });
      continue;
    }
    for (const [property, values] of properties) {
      const subject = { registry, objectid, className, property, values };
      findings.push(...propertyValue.check(subject, {}));
      findings.push(...codelistValue.check(subject, {}));
    }
  }
  return findings;
}

/**
 * Geometry rules on a created tree. Children first, so a polygon a solid shares with a
 * boundary surface is reported once, on the surface.
 */
function geometryFindings(feature: NewFeature, seen: Set<string>): Finding[] {
  const findings = feature.children.flatMap((c) => geometryFindings(c.feature, seen));
  for (const { geometry } of feature.geometries) {
    const polygons = geometry.polygons.map((p) => ({ ...p, id: p.objectid }));
    const fresh = polygons.filter((p) => !seen.has(p.id));
    for (const p of fresh) seen.add(p.id);
    const subject = { objectid: feature.objectid, polygons: fresh };
    const broken = invalidRing.check(subject, invalidRing.defaults);
    findings.push(...broken);
    const sound = {
      ...subject,
      polygons: fresh.filter((_, i) => !broken.some((f) => f.details.polygonIndex === i)),
    };
    findings.push(...nonPlanarPolygon.check(sound, nonPlanarPolygon.defaults));
    findings.push(...foldedPolygon.check(sound, foldedPolygon.defaults));
    if (geometry.type === "Solid") {
      const shell = { objectid: feature.objectid, solidId: geometry.objectid, polygons };
      findings.push(...invalidShell.check(shell, invalidShell.defaults));
    }
  }
  return findings;
}

const classesIn = (feature: NewFeature): [string, string][] => [
  [feature.objectid, feature.className],
  ...feature.children.flatMap((c) => classesIn(c.feature)),
];

/** Findings that prevent a commit. Until profiles exist (M2), every error blocks. */
export const isBlocking = (finding: Finding) => finding.severity === "error";

const FEATURE_CURRENT = "semantic.feature-current";
/** These guard invariants (a source per change set, edits on current versions): no reason lifts them. */
const UNWAIVABLE: ReadonlySet<string> = new Set([changeSetSource.id, FEATURE_CURRENT]);

/** Whether a person may accept a finding with a reason instead of fixing it. */
export const isWaivable = (finding: Pick<Finding, "ruleId">) => !UNWAIVABLE.has(finding.ruleId);
