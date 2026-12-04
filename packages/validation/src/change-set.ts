import { type ChangeSet, collectCreations, collectEdits, type NewFeature } from "@gromatica/core";
import type { Registry } from "@gromatica/schema";
import { requiredProperty } from "./completeness/required-property.ts";
import {
  changedSinceOpened,
  type OpenDraft,
  overlappingDraft,
} from "./concurrency/concurrent-edits.ts";
import { foldedPolygon } from "./geometry/folded-polygon.ts";
import { invalidRing } from "./geometry/invalid-ring.ts";
import { invalidShell } from "./geometry/invalid-shell.ts";
import { nonPlanarPolygon } from "./geometry/non-planar-polygon.ts";
import { NO_PROFILE, type Profile } from "./profile.ts";
import { changeSetSource } from "./provenance/change-set-source.ts";
import type { Finding } from "./rule.ts";
import { codelistValue } from "./semantic/codelist-value.ts";
import { propertyValue } from "./semantic/property-value.ts";

/** What validation knows of the project and of the edited features' current versions. */
export interface ValidationContext {
  readonly profile: Profile;
  /** Top-level properties with a value, per edited feature's current version. */
  readonly propertiesOf: ReadonlyMap<string, ReadonlySet<string>>;
  /** Other open change sets and what they touch. */
  readonly openDrafts?: readonly OpenDraft[];
  /** Per edited feature, when its current version was committed (ISO 8601). */
  readonly currentSince?: ReadonlyMap<string, string>;
}

/**
 * Every rule that applies to a change set's edits, as run on the server before commit.
 * `classOf` gives the class of each edited feature's current version; missing ones are no
 * longer current and are reported. Features created in the change set have the class they
 * are created with, and their geometry is checked (val3dity-aligned rules). Created and
 * edited features are checked against the profile's requirements as the change set leaves
 * them.
 */
export function validateChangeSet(
  registry: Registry,
  changeSet: ChangeSet,
  classOf: ReadonlyMap<string, string>,
  context: ValidationContext = { profile: NO_PROFILE, propertiesOf: new Map() },
): Finding[] {
  const { profile } = context;
  const findings = changeSetSource.check(changeSet, changeSetSource.defaults);
  const creations = [...collectCreations(changeSet.operations).values()];
  const created = new Map(creations.flatMap(classesIn));
  for (const root of creations) findings.push(...geometryFindings(root, new Set()));
  const edits = collectEdits(changeSet.operations);
  for (const [objectid, properties] of edits) {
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
      const defaultCodeList = profile.codeLists[property];
      findings.push(
        ...codelistValue.check(subject, defaultCodeList === undefined ? {} : { defaultCodeList }),
      );
    }
  }
  if (profile.required.length > 0) {
    const checked = new Map(created);
    for (const objectid of edits.keys()) {
      const className = classOf.get(objectid);
      if (className !== undefined && !checked.has(objectid)) checked.set(objectid, className);
    }
    for (const [objectid, className] of checked) {
      const present = new Set(context.propertiesOf.get(objectid));
      for (const [property, values] of edits.get(objectid) ?? []) {
        if (values.length > 0) present.add(property);
        else present.delete(property);
      }
      findings.push(
        ...requiredProperty.check(
          { registry, profile, objectid, className, properties: present },
          {},
        ),
      );
    }
  }
  const touched = new Set([...edits.keys(), ...created.keys()]);
  findings.push(
    ...overlappingDraft.check({ objectids: touched, others: context.openDrafts ?? [] }, {}),
  );
  const since = new Map(
    [...(context.currentSince ?? [])].filter(([id]) => edits.has(id) && !created.has(id)),
  );
  findings.push(
    ...changedSinceOpened.check({ openedAt: changeSet.createdAt, currentSince: since }, {}),
  );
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

/** Findings that prevent a commit: errors, and findings of the rules the profile makes blocking. */
export const isBlocking = (finding: Finding, profile: Profile = NO_PROFILE) =>
  finding.severity === "error" || profile.blocking.includes(finding.ruleId);

const FEATURE_CURRENT = "semantic.feature-current";
/** These guard invariants (a source per change set, edits on current versions): no reason lifts them. */
const UNWAIVABLE: ReadonlySet<string> = new Set([changeSetSource.id, FEATURE_CURRENT]);

/** Whether a person may accept a finding with a reason instead of fixing it. */
export const isWaivable = (finding: Pick<Finding, "ruleId">) => !UNWAIVABLE.has(finding.ruleId);
