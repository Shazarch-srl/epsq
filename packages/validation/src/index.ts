export {
  type ContainedFeature,
  isBlocking,
  isWaivable,
  standingIn,
  type ValidationContext,
  validateChangeSet,
} from "./change-set.ts";
export {
  type FeaturePart,
  type FeatureSubject,
  profilePartProperties,
  requiredProperty,
} from "./completeness/required-property.ts";
export {
  changedSinceOpened,
  type OpenDraft,
  overlappingDraft,
} from "./concurrency/concurrent-edits.ts";
export { foldedPolygon } from "./geometry/folded-polygon.ts";
export {
  type Footing,
  footingOf,
  type GroundSubject,
  type GroundUnder,
  groundOffset,
  joinGround,
  outlinesOf,
} from "./geometry/ground-offset.ts";
export { invalidRing } from "./geometry/invalid-ring.ts";
export { invalidShell, type ShellSubject } from "./geometry/invalid-shell.ts";
export { nonPlanarPolygon, type PolygonSubject } from "./geometry/non-planar-polygon.ts";
export { type OpeningSubject, openingOutsideHost } from "./geometry/opening-outside-host.ts";
export {
  checkGeometry,
  type Defect,
  type DefectLines,
  type GeometryCheck,
  geometryDefects,
  type LocatedFinding,
  markAlreadyThere,
} from "./geometry/tree.ts";
export { kindOf } from "./kind.ts";
export {
  NO_PROFILE,
  type Profile,
  parseProfile,
  type Requirement,
  requiredOf,
} from "./profile.ts";
export { changeSetSource } from "./provenance/change-set-source.ts";
export type { Finding, Rule, RuleCategory, Severity } from "./rule.ts";
export { codelistValue } from "./semantic/codelist-value.ts";
export { type PropertyEditSubject, propertyValue } from "./semantic/property-value.ts";
export { type TextureSubject, textureDropped } from "./semantic/texture-dropped.ts";
