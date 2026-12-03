import { type ChangeSet, collectCreations, collectEdits, type NewFeature } from "@groma/core";
import type { Registry } from "@groma/schema";
import { changeSetSource } from "./provenance/change-set-source.ts";
import type { Finding } from "./rule.ts";
import { codelistValue } from "./semantic/codelist-value.ts";
import { propertyValue } from "./semantic/property-value.ts";

/**
 * Every rule that applies to a change set's edits, as run on the server before commit.
 * `classOf` gives the class of each edited feature's current version; missing ones are no
 * longer current and are reported. Features created in the change set have the class they
 * are created with.
 */
export function validateChangeSet(
  registry: Registry,
  changeSet: ChangeSet,
  classOf: ReadonlyMap<string, string>,
): Finding[] {
  const findings = changeSetSource.check(changeSet, changeSetSource.defaults);
  const created = new Map([...collectCreations(changeSet.operations).values()].flatMap(classesIn));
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
