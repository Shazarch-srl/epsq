/**
 * Validating a change set (docs/architecture/validation.md): its draft checked against the stored model, the open
 * drafts and the terrain, the findings recorded (waivers carried over) and its state set.
 */
import {
  type ChangeSet,
  collectCreations,
  collectEdits,
  collectMerges,
  collectRemovals,
  collectReshapes,
  collectSplits,
  collectTextures,
  featureObjectids,
  featureReferences,
  markValidated,
} from "@epsq/core";
import {
  classesOf,
  listChangeSets,
  listFindings,
  loadChangeSet,
  partsAround,
  propertyNamesOf,
  type Queryable,
  readGeometryTree,
  readStoredTextures,
  replaceFindings,
  setChangeSetStatus,
} from "@epsq/db";
import type { GeometryTree, Vec2 } from "@epsq/geometry";
import { type Registry, referencesIn } from "@epsq/schema";
import {
  type Finding,
  footingOf,
  type GroundUnder,
  isBlocking,
  type OpenDraft,
  outlinesOf,
  type Profile,
  standingIn,
  validateChangeSet,
} from "@epsq/validation";

/** What validating reads besides the database. */
export interface ValidationDeps {
  readonly registry: Registry;
  readonly profile: Profile;
  /** The containing properties whose parts the profile judges with their container. */
  readonly partVia: readonly string[];
  readonly now: () => Date;
  /** The terrain along outlines in the database CRS, where a layer covers them (ADR-0021). */
  readonly groundUnder?: (
    outlines: readonly (readonly Vec2[])[],
  ) => Promise<GroundUnder | undefined>;
}

/**
 * Validate `changeSet`, already a draft in the database, as a draft: replace its findings
 * with fresh ones, keeping those waived, and mark it validated when none blocks.
 */
export async function validateDraft(
  tx: Queryable,
  deps: ValidationDeps,
  changeSet: ChangeSet,
): Promise<void> {
  const { registry, profile, partVia, now, groundUnder } = deps;
  const draft: ChangeSet = { ...changeSet, status: "draft" };
  const edits = collectEdits(draft.operations);
  // Features whose shape the change set replaces: their stored geometry tells the
  // defects they already had from those the change makes.
  const reshaped = [
    ...new Set([
      ...collectReshapes(draft.operations).keys(),
      ...collectSplits(draft.operations).keys(),
      ...[...collectMerges(draft.operations).values()].flatMap((m) => [
        m.feature.objectid,
        ...m.merged,
      ]),
    ]),
  ];
  const textured = collectTextures(draft.operations).map((t) => t.objectid);
  const objectids = [...new Set([...edits.keys(), ...reshaped, ...textured])];
  const partsOf = await partsAround(tx, objectids, partVia);
  // Features the edits (a group's members) and the creations refer to must be current too.
  const referenced = [
    ...[...edits.values()].flatMap((properties) =>
      [...properties.values()].flat().flatMap((v) => referencesIn(registry, v)),
    ),
    ...[...collectCreations(draft.operations).values()]
      .flatMap(featureReferences)
      .map((r) => r.objectid),
  ];
  const removals = [...collectRemovals(draft.operations).keys()];
  const around = [
    ...new Set([
      ...objectids,
      ...removals,
      ...partsOf.keys(),
      ...[...partsOf.values()].flat().map((p) => p.objectid),
      ...referenced,
    ]),
  ];
  const classOf = await classesOf(tx, around);
  const propertiesOf = await propertyNamesOf(tx, around);
  const stored = await storedTrees(tx, reshaped);
  const findings = validateChangeSet(registry, draft, classOf, {
    profile,
    propertiesOf,
    partsOf,
    openDrafts: await openDrafts(tx, changeSet.id),
    currentSince: await currentSince(tx, [...objectids, ...removals]),
    stored,
    ground: await groundOf(standingIn(draft), groundUnder),
    storedGround: await groundOf(stored, groundUnder),
    textures: await readStoredTextures(tx, reshaped),
  });
  const waived = new Set(
    (await listFindings(tx, changeSet.id)).filter((f) => f.status === "waived").map(findingKey),
  );
  const fresh = findings.filter((f) => !waived.has(findingKey(f)));
  await replaceFindings(tx, changeSet.id, fresh, now());
  const validated = markValidated(draft, fresh.filter((f) => isBlocking(f, profile)).length);
  if (validated.ok) await setChangeSetStatus(tx, changeSet.id, "validated");
}

/** The terrain under each tree that stands on a footing, by objectid. */
async function groundOf(
  trees: readonly GeometryTree[],
  groundUnder: ValidationDeps["groundUnder"],
): Promise<Map<string, GroundUnder>> {
  const ground = new Map<string, GroundUnder>();
  if (groundUnder === undefined) return ground;
  for (const tree of trees) {
    const footing = footingOf(tree);
    const reading = footing && (await groundUnder(outlinesOf(footing)));
    if (reading !== undefined) ground.set(tree.objectid, reading);
  }
  return ground;
}

/** The other open change sets and the features each edits, creates or reshapes (ADR-0010). */
async function openDrafts(tx: Queryable, except: string): Promise<OpenDraft[]> {
  const open = [...(await listChangeSets(tx, "draft")), ...(await listChangeSets(tx, "validated"))];
  const drafts: OpenDraft[] = [];
  for (const summary of open.filter((c) => c.id !== except)) {
    const other = await loadChangeSet(tx, summary.id);
    if (other === undefined) continue;
    const trees = [
      ...collectCreations(other.operations).values(),
      ...collectReshapes(other.operations).values(),
      ...[...collectSplits(other.operations).values()].flatMap((s) => [s.feature, ...s.pieces]),
      ...[...collectMerges(other.operations).values()].map((m) => m.feature),
    ];
    drafts.push({
      id: other.id,
      intent: other.intent,
      author: summary.authorName,
      objectids: new Set([
        ...collectEdits(other.operations).keys(),
        ...trees.flatMap(featureObjectids),
        ...collectRemovals(other.operations).keys(),
        ...[...collectMerges(other.operations).values()].flatMap((m) => m.merged),
      ]),
    });
  }
  return drafts;
}

/** The stored geometry of the current versions of `objectids`; one at a time on `tx`. */
async function storedTrees(tx: Queryable, objectids: readonly string[]): Promise<GeometryTree[]> {
  const trees: GeometryTree[] = [];
  for (const objectid of objectids) {
    const tree = await readGeometryTree(tx, objectid);
    if (tree !== undefined) trees.push(tree);
  }
  return trees;
}

/** When each feature's current version was committed. */
async function currentSince(
  tx: Queryable,
  objectids: readonly string[],
): Promise<Map<string, string>> {
  const { rows } = await tx.query<{ objectid: string; since: Date }>(
    `select objectid, creation_date as since from citydb.feature
      where objectid = any($1) and termination_date is null and creation_date is not null`,
    [objectids],
  );
  return new Map(rows.map((r) => [r.objectid, new Date(r.since).toISOString()]));
}

/** Same rule, feature and details: a waiver covers the finding in later runs too. */
const findingKey = (f: Pick<Finding, "ruleId" | "ruleVersion" | "objectid" | "details">) =>
  canonical([f.ruleId, f.ruleVersion, f.objectid ?? null, f.details]);

/** JSON with object keys sorted: jsonb does not keep the order details were written in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
