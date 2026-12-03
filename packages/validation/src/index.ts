export { isBlocking, isWaivable, validateChangeSet } from "./change-set.ts";
export { foldedPolygon } from "./geometry/folded-polygon.ts";
export { invalidRing } from "./geometry/invalid-ring.ts";
export { invalidShell, type ShellSubject } from "./geometry/invalid-shell.ts";
export { nonPlanarPolygon, type PolygonSubject } from "./geometry/non-planar-polygon.ts";
export { changeSetSource } from "./provenance/change-set-source.ts";
export type { Finding, Rule, RuleCategory, Severity } from "./rule.ts";
export { codelistValue } from "./semantic/codelist-value.ts";
export { type PropertyEditSubject, propertyValue } from "./semantic/property-value.ts";
