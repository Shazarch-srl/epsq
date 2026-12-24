import { requiredProperty } from "./completeness/required-property.ts";
import { overlappingDraft } from "./concurrency/concurrent-edits.ts";
import { foldedPolygon } from "./geometry/folded-polygon.ts";
import { groundOffset } from "./geometry/ground-offset.ts";
import { invalidRing } from "./geometry/invalid-ring.ts";
import { invalidShell } from "./geometry/invalid-shell.ts";
import { nonPlanarPolygon } from "./geometry/non-planar-polygon.ts";
import { openingOutsideHost } from "./geometry/opening-outside-host.ts";
import type { Finding } from "./rule.ts";
import { codelistValue } from "./semantic/codelist-value.ts";
import { propertyValue } from "./semantic/property-value.ts";

/**
 * Per rule, the details that say what is wrong; its others say where and by how much. A rule not
 * listed here makes findings to judge one by one: a new rule never groups by accident.
 */
const WHAT_IS_WRONG: ReadonlyMap<string, readonly string[]> = new Map([
  [invalidRing.id, ["val3dityCode"]],
  [nonPlanarPolygon.id, []],
  [foldedPolygon.id, []],
  [invalidShell.id, ["val3dityCode"]],
  [openingOutsideHost.id, []],
  [groundOffset.id, []],
  [requiredProperty.id, ["property"]],
  [propertyValue.id, ["path", "problem"]],
  [codelistValue.id, ["path", "code", "codeSpace"]],
  [overlappingDraft.id, ["changeSetId"]],
]);

/**
 * Names what is wrong, whichever feature it is on: findings of one kind are the same problem, so
 * a person can accept them together with one reason.
 */
export function kindOf(
  finding: Pick<Finding, "ruleId" | "ruleVersion" | "severity" | "objectid" | "details">,
): string {
  const { ruleId, ruleVersion, severity, objectid, details } = finding;
  const what = WHAT_IS_WRONG.get(ruleId);
  return JSON.stringify([
    ruleId,
    ruleVersion,
    severity,
    details.alreadyThere === true,
    ...(what === undefined ? [objectid, details] : what.map((name) => details[name])),
  ]);
}
