import {
  buildingPartCreations,
  type ChangeSet,
  collectBuildingParts,
  collectCreations,
  collectEdits,
  collectGenerated,
  collectMerges,
  collectRemovals,
  collectReshapes,
  collectSplits,
  collectTextures,
  featureObjectids,
  featureReferences,
  type NewFeature,
  type StoredTexture,
} from "@epsq/core";
import type { GeometryTree } from "@epsq/geometry";
import { label, type Registry, referencesIn } from "@epsq/schema";
import { requiredProperty } from "./completeness/required-property.ts";
import {
  changedSinceOpened,
  type OpenDraft,
  overlappingDraft,
} from "./concurrency/concurrent-edits.ts";
import type { GroundUnder } from "./geometry/ground-offset.ts";
import {
  type Defect,
  geometryDefects,
  groundDefectsOf,
  markAlreadyThere,
} from "./geometry/tree.ts";
import { NO_PROFILE, type Profile } from "./profile.ts";
import { changeSetSource } from "./provenance/change-set-source.ts";
import { importLeftOut } from "./provenance/import-left-out.ts";
import type { Finding } from "./rule.ts";
import { codelistValue } from "./semantic/codelist-value.ts";
import { propertyValue } from "./semantic/property-value.ts";
import { textureDropped } from "./semantic/texture-dropped.ts";

/** What validation knows of the project and of the edited features' current versions. */
export interface ValidationContext {
  readonly profile: Profile;
  /** Top-level properties with a value, per current version of an edited feature or part. */
  readonly propertiesOf: ReadonlyMap<string, ReadonlySet<string>>;
  /**
   * The contained features of each edited feature and of each feature containing an edited
   * one, which are checked too: a part's edit can complete or break its building.
   */
  readonly partsOf?: ReadonlyMap<string, readonly ContainedFeature[]>;
  /** Other open change sets and what they touch. */
  readonly openDrafts?: readonly OpenDraft[];
  /** Per edited feature, when its current version was committed (ISO 8601). */
  readonly currentSince?: ReadonlyMap<string, string>;
  /**
   * The current versions, as stored, of the features the change set reshapes, splits or
   * merges: a geometry defect they already had is told apart from one the change makes.
   */
  readonly stored?: readonly GeometryTree[];
  /**
   * The terrain along the footing of each feature `standingIn` gives, by objectid, and along
   * that of each stored tree: whether it stands on the ground (roadmap R6).
   */
  readonly ground?: ReadonlyMap<string, GroundUnder>;
  readonly storedGround?: ReadonlyMap<string, GroundUnder>;
  /**
   * The textures of the features the change set reshapes, splits or merges, as stored, and the
   * top-level feature of each of those features: which textures a new shape keeps (ADR-0025).
   */
  readonly textures?: {
    readonly stored: readonly StoredTexture[];
    readonly tops: ReadonlyMap<string, string>;
  };
}

/**
 * The features of a change set whose shape it makes, each checked against the terrain:
 * created ones, building parts added, and reshaped, split and merged ones.
 */
export function standingIn(changeSet: ChangeSet): GeometryTree[] {
  const ops = changeSet.operations;
  const splits = [...collectSplits(ops).values()];
  const trees = [
    ...collectCreations(ops).values(),
    ...splits.flatMap((s) => [s.feature, ...s.pieces]),
    ...[...collectBuildingParts(ops).values()].flatMap((e) =>
      buildingPartCreations(e).filter((p) =>
        e.parts.some((added) => added.objectid === p.objectid),
      ),
    ),
    ...collectReshapes(ops).values(),
    ...[...collectMerges(ops).values()].map((m) => m.feature),
  ];
  return [...new Map(trees.map((t) => [t.objectid, t])).values()];
}

/** A feature contained in another: through which property, and its class. */
export interface ContainedFeature {
  readonly objectid: string;
  readonly className: string;
  /** The containing property, e.g. `bldg:buildingPart`. */
  readonly via: string;
}

/**
 * Every rule that applies to a change set's edits, as run on the server before commit.
 * `classOf` gives the class of each edited feature's current version; missing ones are no
 * longer current and are reported. Features created in the change set have the class they
 * are created with, and their geometry is checked (val3dity-aligned rules), as is the new
 * geometry of reshaped, split and merged features (ADR-0017, ADR-0018). Created and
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
  const splits = [...collectSplits(changeSet.operations).values()];
  // A split's pieces are created; the piece that continues is the feature reshaped.
  const creations = [
    ...collectCreations(changeSet.operations).values(),
    ...splits.flatMap((s) => s.pieces),
  ];
  findings.push(
    ...importLeftOut.check(
      [...collectGenerated(changeSet.operations).values()],
      importLeftOut.defaults,
    ),
  );
  const extensions = [...collectBuildingParts(changeSet.operations).values()];
  const created = new Map(
    [...creations, ...extensions.flatMap(buildingPartCreations)].flatMap(classesIn),
  );
  const defects: Defect[] = creations.flatMap(geometryDefects);
  const merges = [...collectMerges(changeSet.operations).values()];
  const reshapes = [
    ...collectReshapes(changeSet.operations).values(),
    ...splits.map((s) => s.feature),
    ...merges.map((m) => m.feature),
  ];
  for (const tree of reshapes) {
    if (classOf.has(tree.objectid)) defects.push(...geometryDefects(tree));
    else findings.push(notCurrent(tree.objectid));
  }
  for (const tree of standingIn(changeSet)) {
    if (created.has(tree.objectid) || classOf.has(tree.objectid))
      defects.push(...groundDefectsOf(tree, context.ground?.get(tree.objectid)));
  }
  const before = (context.stored ?? []).flatMap((tree) => [
    ...geometryDefects(tree),
    ...groundDefectsOf(tree, context.storedGround?.get(tree.objectid)),
  ]);
  findings.push(...markAlreadyThere(defects, before));
  const removals = collectRemovals(changeSet.operations);
  const ending = [...merges.flatMap((m) => m.merged), ...removals.keys()];
  for (const objectid of ending) if (!classOf.has(objectid)) findings.push(notCurrent(objectid));
  // A texture is laid on a stored surface, and a new shape keeps the stored ones (ADR-0025).
  const laid = collectTextures(changeSet.operations);
  const textured = [...new Set(laid.map((t) => t.objectid))];
  for (const objectid of textured) if (!classOf.has(objectid)) findings.push(notCurrent(objectid));
  if (context.textures !== undefined) {
    const { stored, tops } = context.textures;
    const trees = reshapes.flatMap((tree) => {
      const top = tops.get(tree.objectid);
      return top === undefined ? [] : [{ tree, top }];
    });
    findings.push(...textureDropped.check({ trees, stored, laid }, textureDropped.defaults));
  }
  const gone = (id: string) => removals.has(id) || (!created.has(id) && !classOf.has(id));
  for (const { from, property, objectid } of creations.flatMap(featureReferences)) {
    if (gone(objectid)) findings.push(refersToGone(from.objectid, property, objectid));
  }
  const edits = collectEdits(changeSet.operations);
  for (const [objectid, properties] of edits) {
    const className = created.get(objectid) ?? classOf.get(objectid);
    if (className === undefined) {
      findings.push(notCurrent(objectid));
      continue;
    }
    for (const [property, values] of properties) {
      const subject = { registry, objectid, className, property, values };
      findings.push(...propertyValue.check(subject, {}));
      const missing = values.flatMap((v) => referencesIn(registry, v)).filter(gone);
      for (const id of new Set(missing)) findings.push(refersToGone(objectid, property, id));
      const defaultCodeList = profile.codeLists[property];
      findings.push(
        ...codelistValue.check(subject, defaultCodeList === undefined ? {} : { defaultCodeList }),
      );
    }
  }
  if (profile.required.length > 0) {
    const checked = new Map(created);
    for (const objectid of [
      ...edits.keys(),
      ...(context.partsOf?.keys() ?? []),
      ...extensions.map((e) => e.feature.objectid),
    ]) {
      const className = classOf.get(objectid);
      if (className !== undefined && !checked.has(objectid)) checked.set(objectid, className);
    }
    const createdParts = new Map([
      ...creations.flatMap(containedIn),
      ...extensions.flatMap((e) => containedIn(e.feature)),
    ]);
    // Pieces inherit the attributes of the feature they were cut from, as it is left.
    const inherited = new Map(splits.flatMap((s) => s.pieces.map((p) => [p.objectid, s] as const)));
    const present = (objectid: string): Set<string> => {
      const split = inherited.get(objectid);
      const names = new Set(
        split === undefined
          ? context.propertiesOf.get(objectid)
          : [...present(split.feature.objectid)].filter((n) => !split.notInherited.includes(n)),
      );
      for (const [property, values] of edits.get(objectid) ?? []) {
        if (values.length > 0) names.add(property);
        else names.delete(property);
      }
      return names;
    };
    // A part is reported once, whether checked itself or through the feature containing it.
    const reported = new Set<string>();
    for (const [objectid, className] of checked) {
      const parts = (createdParts.get(objectid) ?? context.partsOf?.get(objectid) ?? []).map(
        (part) => ({ ...part, properties: present(part.objectid) }),
      );
      const subject = { registry, profile, objectid, className, properties: present(objectid) };
      for (const finding of requiredProperty.check({ ...subject, parts }, {})) {
        const key = `${finding.objectid} ${finding.details.property}`;
        if (!reported.has(key)) findings.push(finding);
        reported.add(key);
      }
    }
  }
  const touched = new Set([
    ...edits.keys(),
    ...created.keys(),
    ...reshapes.flatMap(featureObjectids),
    ...ending,
    ...textured,
  ]);
  findings.push(
    ...overlappingDraft.check({ objectids: touched, others: context.openDrafts ?? [] }, {}),
  );
  const reshaped = new Set([...reshapes.map((r) => r.objectid), ...ending, ...textured]);
  const since = new Map(
    [...(context.currentSince ?? [])].filter(
      ([id]) => (edits.has(id) || reshaped.has(id)) && !created.has(id),
    ),
  );
  findings.push(
    ...changedSinceOpened.check({ openedAt: changeSet.createdAt, currentSince: since }, {}),
  );
  return findings;
}

const notCurrent = (objectid: string): Finding => ({
  ruleId: FEATURE_CURRENT,
  ruleVersion: 1,
  severity: "error",
  objectid,
  message: `Feature ${objectid} no longer has a current version. Remove it from this change set.`,
  details: {},
});

const refersToGone = (objectid: string, property: string, target: string): Finding => ({
  ruleId: FEATURE_CURRENT,
  ruleVersion: 1,
  severity: "error",
  objectid,
  message: `${label(property)} refers to ${target}, which has no current version. Remove it.`,
  details: { property, target },
});

/** Each created feature's contained features, the whole tree down. */
const containedIn = (feature: NewFeature): [string, ContainedFeature[]][] => [
  [
    feature.objectid,
    feature.children.map((c) => ({
      objectid: c.feature.objectid,
      className: c.feature.className,
      via: c.property,
    })),
  ],
  ...feature.children.flatMap((c) => containedIn(c.feature)),
];

const classesIn = (feature: NewFeature): [string, string][] => [
  [feature.objectid, feature.className],
  ...feature.children.flatMap((c) => classesIn(c.feature)),
];

/**
 * Findings that prevent a commit: errors, and findings of the rules the profile makes
 * blocking, unless the data already had them before the change.
 */
export const isBlocking = (finding: Finding, profile: Profile = NO_PROFILE) =>
  finding.details.alreadyThere !== true &&
  (finding.severity === "error" || profile.blocking.includes(finding.ruleId));

const FEATURE_CURRENT = "semantic.feature-current";
/** These guard invariants (a source per change set, edits on current versions): no reason lifts them. */
const UNWAIVABLE: ReadonlySet<string> = new Set([changeSetSource.id, FEATURE_CURRENT]);

/** Whether a person may accept a finding with a reason instead of fixing it. */
export const isWaivable = (finding: Pick<Finding, "ruleId">) => !UNWAIVABLE.has(finding.ruleId);
