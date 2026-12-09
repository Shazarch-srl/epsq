/**
 * Commit by termination (ADR-0003, ADR-0010): every edited top-level feature tree is copied
 * as a new version, the edits are applied to the copy, and the old rows are terminated.
 * The only code that writes to `citydb`. Runs inside the caller's transaction.
 */
import {
  type AddBuildingPartsParams,
  buildingPartCreations,
  featureObjectids,
  type MergeFeaturesParams,
  type NewFeature,
  type PropertyInput,
  type SplitFeatureParams,
  type TextureSurfaceParams,
} from "@epsq/core";
import {
  effectiveProperties,
  type InputProblem,
  type PropertyRowInput,
  type Registry,
  toPropertyRows,
} from "@epsq/schema";
import {
  type BuildingPartsPlan,
  buildingPartsPlan,
  buildingPartsSource,
  moveBuildingEnvelope,
} from "./building-parts.ts";
import {
  type CreatedFeature,
  type CreationError,
  checkTree,
  insertCreations,
  type Provenance,
  takenObjectids,
} from "./create.ts";
import { idsByName } from "./ids.ts";
import { endMerged } from "./merge.ts";
import type { Queryable } from "./queryable.ts";
import { applyReshapes, recomputeEnvelopes } from "./reshape.ts";
import { insertPieces } from "./split.ts";
import {
  keepTextures,
  layTextures,
  pruneAppearances,
  readKeptTextures,
  type TextureError,
} from "./textures.ts";

export interface CommitInput {
  readonly changeSetId: string;
  readonly intent: string;
  readonly committer: { readonly id: string; readonly name: string };
  /** objectid → qualified property → its new values (see `collectEdits`). */
  readonly edits: ReadonlyMap<string, ReadonlyMap<string, readonly PropertyInput[]>>;
  /** Feature trees to create (see `collectCreations`, ADR-0012). */
  readonly creations: readonly NewFeature[];
  readonly buildingParts?: readonly AddBuildingPartsParams[];
  /** New trees of current features (see `collectReshapes`, ADR-0017). */
  readonly reshapes: readonly NewFeature[];
  /** Current features cut in pieces (see `collectSplits`, ADR-0018). */
  readonly splits: readonly Pick<SplitFeatureParams, "feature" | "pieces" | "notInherited">[];
  /** Current features others are merged into (see `collectMerges`, ADR-0018). */
  readonly merges: readonly Pick<MergeFeaturesParams, "feature" | "merged">[];
  /** Textures laid on surfaces or taken off (see `collectTextures`, ADR-0025). */
  readonly textures?: readonly TextureSurfaceParams[];
  readonly now: Date;
}

export interface FeatureVersion {
  readonly objectid: string;
  readonly previousId: number;
  readonly newId: number;
}

export type CommitError =
  | CreationError
  | TextureError
  | { readonly code: "not-current"; readonly objectids: readonly string[] }
  | { readonly code: "ambiguous"; readonly objectids: readonly string[] }
  | { readonly code: "changed-meanwhile" }
  | { readonly code: "not-validated" }
  | {
      readonly code: "invalid-edit";
      readonly objectid: string;
      readonly property: string;
      readonly problems: readonly InputProblem[];
    };

export type CommitResult =
  | {
      readonly ok: true;
      readonly versions: readonly FeatureVersion[];
      readonly created: readonly { readonly objectid: string; readonly id: number }[];
      /** Features ended without a new version: left out of a reshape (ADR-0017). */
      readonly terminated: readonly string[];
    }
  | { readonly ok: false; readonly error: CommitError };

/**
 * PROPERTY columns copied to a new version. A test compares this list with the live table,
 * so a 3DCityDB upgrade that adds a column fails loudly instead of losing data.
 */
export const PROPERTY_COLUMNS = [
  "datatype_id",
  "namespace_id",
  "name",
  "val_int",
  "val_double",
  "val_string",
  "val_timestamp",
  "val_uri",
  "val_codespace",
  "val_uom",
  "val_array",
  "val_lod",
  "val_geometry_id",
  "val_implicitgeom_id",
  "val_implicitgeom_refpoint",
  "val_appearance_id",
  "val_address_id",
  "val_feature_id",
  "val_relation_type",
  "val_content",
  "val_content_mime_type",
] as const;

/** Columns an edit may fill, with their SQL types for `jsonb_to_recordset`. */
const VALUE_COLUMNS: Readonly<Record<string, string>> = {
  val_int: "bigint",
  val_double: "double precision",
  val_string: "text",
  val_timestamp: "timestamptz",
  val_uri: "text",
  val_codespace: "text",
  val_uom: "text",
  val_lod: "text",
  val_content: "text",
  val_content_mime_type: "text",
  // A `relates` reference (a group member, ADR-0019), resolved to the row it points at.
  val_feature_id: "bigint",
  val_relation_type: "integer",
};

/**
 * Write a validated change set's edits as new feature versions and mark it committed.
 * On an error result some rows may already be written: the caller must roll back.
 */
export async function writeCommit(
  tx: Queryable,
  registry: Registry,
  input: CommitInput,
): Promise<CommitResult> {
  const extensions = input.buildingParts ?? [];
  const created = new Set(
    [
      ...input.creations,
      ...input.splits.flatMap((s) => s.pieces),
      ...extensions.flatMap(buildingPartCreations),
    ].flatMap(featureObjectids),
  );
  // What continues a split or a merge is the feature's new tree, applied as a reshape is.
  const reshapes = [
    ...input.reshapes,
    ...input.splits.map((s) => s.feature),
    ...input.merges.map((m) => m.feature),
  ];
  const recreated = reshapes.find((r) => created.has(r.objectid));
  if (recreated !== undefined) {
    const message = "A feature created in this change set is reshaped by creating it again.";
    return fail({ code: "invalid-creation", objectid: recreated.objectid, message });
  }
  const objectids = [
    ...new Set([
      ...[...input.edits.keys()].filter((id) => !created.has(id)),
      ...reshapes.map((r) => r.objectid),
      ...extensions.map((e) => e.feature.objectid),
      ...input.merges.flatMap((m) => m.merged),
      ...(input.textures ?? []).map((t) => t.objectid),
    ]),
  ];

  // 1. The current rows of the edited features, and their top-level roots, locked.
  const current = await currentRows(tx, objectids);
  if (!current.ok) return current;
  const { targets } = current;
  const rootIds = await lockedRoots(tx, targets);
  if (rootIds === undefined) return fail({ code: "changed-meanwhile" });
  const kept = await readKeptTextures(tx, rootIds);
  const planned = await planBuildingParts(tx, { registry, input, targets, reshapes });
  if (!planned.ok) return planned;
  const { plans } = planned;

  // 2. Copy each tree.
  const provenance = {
    now: input.now.toISOString(),
    person: input.committer.name,
    reason: input.intent,
    lineage: `epsq:change_set:${input.changeSetId}`,
  };
  const newIdOf = await copyTrees(tx, rootIds, provenance);

  // 3. Apply the edits to the new versions. Their rows were written above, in this
  // transaction: replacing them changes no committed data (ADR-0010).
  const edited = await applyEdits(tx, registry, input.edits, targets, newIdOf);
  if (!edited.ok) return edited;
  const copyOf = (objectid: string) => {
    const target = targets.find((t) => t.objectid === objectid);
    const copyId = target === undefined ? undefined : newIdOf.get(target.id);
    if (copyId === undefined) throw new Error(`Feature ${objectid} was not copied`);
    return copyId;
  };
  const mainParts: CreatedFeature[] = [];
  for (const plan of plans) {
    if (plan.main === undefined) continue;
    const checked = checkTree(registry, plan.tree);
    if (checked !== undefined) return fail(checked);
    const taken = await takenObjectids(tx, [plan.main.feature]);
    if (taken !== undefined) return fail(taken);
    await moveBuildingEnvelope(
      tx,
      registry,
      copyOf(plan.tree.objectid),
      { ...plan, main: plan.main },
      provenance,
      mainParts,
    );
  }
  const reshaped = await applyReshapes(
    tx,
    registry,
    [...reshapes, ...plans.map((p) => p.tree)].map((tree) => ({
      tree,
      copyId: copyOf(tree.objectid),
    })),
    provenance,
  );
  if (!reshaped.ok) return fail(reshaped.error);
  for (const main of mainParts) await recomputeEnvelopes(tx, main.id);
  const ended = await endMerged(
    tx,
    input.merges.map((m) => ({
      objectid: m.feature.objectid,
      copyId: copyOf(m.feature.objectid),
      mergedCopyIds: m.merged.map(copyOf),
    })),
  );
  if (!ended.ok) return fail(ended.error);
  await tx.query("update fmap set dropped = true where new_id = any($1::bigint[])", [
    [...reshaped.removed, ...ended.removed],
  ]);

  // 4. Insert created trees and split-off pieces, and apply their edits; nothing older refers
  // to them. Pieces inherit the attributes of the copy they were cut from, edits included.
  const inserted = await insertCreations(tx, registry, input.creations, provenance);
  if (!inserted.ok) return fail(inserted.error);
  const pieces = await insertPieces(
    tx,
    registry,
    input.splits.map((s) => ({ ...s, copyId: copyOf(s.feature.objectid) })),
    provenance,
  );
  if (!pieces.ok) return fail(pieces.error);
  const createdTargets = [
    ...inserted.created,
    ...pieces.created,
    ...reshaped.created,
    ...mainParts,
  ].map((c) => ({
    id: c.id,
    objectid: c.objectid,
    class_name: c.className,
  }));
  const ownIds = new Map(createdTargets.map((c) => [c.id, c.id]));
  const editedNew = await applyEdits(tx, registry, input.edits, createdTargets, ownIds);
  if (!editedNew.ok) return editedNew;

  // 5. Textures follow the rings written anew, then those laid in this change set apply.
  const ids = await idsByName(tx);
  const tops = new Map(
    rootIds.map((root) => {
      const objectid = targets.find((t) => t.id === root)?.objectid;
      const split = input.splits.find((s) => s.feature.objectid === objectid);
      const pieceIds = (split?.pieces ?? []).flatMap(
        (piece) => pieces.created.find((c) => c.objectid === piece.objectid)?.id ?? [],
      );
      return [root, [newIdOf.get(root), ...pieceIds].flatMap((id) => id ?? [])];
    }),
  );
  await keepTextures(tx, ids, { kept, tops });
  const laid = await layTextures(
    tx,
    ids,
    (input.textures ?? []).map((texture) => ({ texture, surface: copyOf(texture.objectid) })),
  );
  if (!laid.ok) return fail(laid.error);
  await pruneAppearances(tx, [
    ...new Set([...kept.flatMap((k) => tops.get(k.root) ?? []), ...laid.tops]),
  ]);

  // 6. Terminate the old rows: only termination_date changes (data-reliability.md).
  await tx.query(
    "update citydb.feature set termination_date = $1 where id in (select old_id from fmap)",
    [input.now.toISOString()],
  );

  // 7. Ledger.
  return recordLedger(tx, input, [
    ...inserted.created,
    ...reshaped.created,
    ...pieces.created,
    ...mainParts,
  ]);
}

/** A current feature row an edit applies to. */
interface Target {
  readonly id: string;
  readonly objectid: string;
  readonly class_name: string;
}

/** The current row of each objectid, with its class; an error when one has none or several. */
async function currentRows(
  tx: Queryable,
  objectids: readonly string[],
): Promise<
  | { readonly ok: true; readonly targets: Target[] }
  | { readonly ok: false; readonly error: CommitError }
> {
  const { rows: targets } = await tx.query<Target>(
    `select f.id::text, f.objectid, n.alias || ':' || o.classname as class_name
       from citydb.feature f
       join citydb.objectclass o on o.id = f.objectclass_id
       join citydb.namespace n on n.id = o.namespace_id
      where f.objectid = any($1) and f.termination_date is null`,
    [objectids],
  );
  const found = Map.groupBy(targets, (t) => t.objectid);
  const missing = objectids.filter((id) => !found.has(id));
  if (missing.length > 0) return fail({ code: "not-current", objectids: missing });
  const ambiguous = objectids.filter((id) => (found.get(id)?.length ?? 0) > 1);
  if (ambiguous.length > 0) return fail({ code: "ambiguous", objectids: ambiguous });

  return { ok: true, targets };
}

/**
 * The top-level features containing `targets`, and those of the current features that refer
 * to them, locked for update; undefined when one changed meanwhile.
 */
async function lockedRoots(
  tx: Queryable,
  targets: readonly Target[],
): Promise<string[] | undefined> {
  const rootIds = await rootsOf(
    tx,
    targets.map((t) => t.id),
  );
  // A current feature that relates to a copied one (a group to its members) gets a new version
  // too, its reference moved to the copy: every reference in the current model stays on a
  // current row, which is all other tools such as citydb-tool follow (ADR-0019).
  for (let added = rootIds; added.length > 0; ) {
    const { rows: referring } = await tx.query<{ id: string }>(
      `with recursive tree (id) as (
         select unnest($1::bigint[])
         union
         select p.val_feature_id
           from tree t
           join citydb.property p on p.feature_id = t.id and p.val_relation_type = 1
           join citydb.feature c on c.id = p.val_feature_id and c.termination_date is null)
       select distinct r.feature_id::text as id
         from citydb.property r
         join tree t on t.id = r.val_feature_id
         join citydb.feature f on f.id = r.feature_id and f.termination_date is null
        where r.val_relation_type = 0`,
      [added],
    );
    const known = new Set(rootIds);
    added = (
      await rootsOf(
        tx,
        referring.map((r) => r.id),
      )
    ).filter((id) => !known.has(id));
    rootIds.push(...added);
  }
  const { rows: locked } = await tx.query<{ id: string }>(
    `select id::text from citydb.feature
      where id = any($1::bigint[]) and termination_date is null
      order by id for update`,
    [rootIds],
  );
  return locked.length === rootIds.length ? rootIds : undefined;
}

/** How each building-parts extension applies to its construction, or why it cannot. */
async function planBuildingParts(
  tx: Queryable,
  args: {
    readonly registry: Registry;
    readonly input: CommitInput;
    readonly targets: readonly Target[];
    /** Every new tree the commit applies as a reshape. */
    readonly reshapes: readonly NewFeature[];
  },
): Promise<
  | { readonly ok: true; readonly plans: BuildingPartsPlan[] }
  | { readonly ok: false; readonly error: CommitError }
> {
  const { registry, input, targets, reshapes } = args;
  const plans: BuildingPartsPlan[] = [];
  for (const extension of input.buildingParts ?? []) {
    const objectid = extension.feature.objectid;
    const target = targets.find((t) => t.objectid === objectid);
    if (target?.id !== String(extension.baseVersion)) return fail({ code: "changed-meanwhile" });
    const source = await buildingPartsSource(tx, registry, extension.baseVersion);
    if (!source.ok) return fail({ code: "invalid-creation", objectid, message: source.problem });
    const related = new Set([
      objectid,
      ...source.snapshot.members.flatMap((m) => featureObjectids(m.feature)),
    ]);
    if (
      reshapes.some((r) => related.has(r.objectid)) ||
      input.merges.some((m) => m.merged.some((id) => related.has(id)))
    ) {
      return fail({
        code: "invalid-creation",
        objectid,
        message: "Finish the other shape edits to this feature before adding parts.",
      });
    }
    const prepared = buildingPartsPlan(source.snapshot, extension);
    if (!prepared.ok)
      return fail({ code: "invalid-creation", objectid, message: prepared.problem });
    const editedWall = prepared.plan.ended.find((id) => input.edits.has(id));
    if (editedWall !== undefined)
      return fail({
        code: "invalid-creation",
        objectid: editedWall,
        message: `The virtual division replaces ${editedWall}, which also has attribute edits in this change set.`,
      });
    plans.push(prepared.plan);
  }
  return { ok: true, plans };
}

/**
 * Copy every feature tree below `rootIds` as a new version, with its geometry, appearances
 * and properties. Temporary maps old id → new id per table, dropped at commit; answers the
 * map of feature ids.
 */
async function copyTrees(
  tx: Queryable,
  rootIds: readonly string[],
  provenance: Provenance,
): Promise<Map<string, string>> {
  await tx.query("drop table if exists pg_temp.fmap, pg_temp.gmap, pg_temp.amap, pg_temp.pmap");
  // Each map numbers the copies in the order of the originals (PostgreSQL evaluates nextval
  // after ORDER BY), so a copy lists its surfaces, attributes and parts as the original did:
  // readers that follow row order, as the inspector's summary of a height does, see the same.
  await tx.query(
    `create temp table fmap on commit drop as
     with recursive tree (id) as (
       select unnest($1::bigint[])
       union
       select p.val_feature_id
         from tree t
         join citydb.property p on p.feature_id = t.id and p.val_relation_type = 1
         join citydb.feature c on c.id = p.val_feature_id and c.termination_date is null)
     select id as old_id, nextval('citydb.feature_seq') as new_id, false as dropped
       from tree order by id`,
    [rootIds],
  );
  await tx.query(
    `insert into citydb.feature (id, objectclass_id, objectid, identifier, identifier_codespace,
            envelope, last_modification_date, updating_person, reason_for_update, lineage,
            creation_date, termination_date, valid_from, valid_to)
     select m.new_id, f.objectclass_id, f.objectid, f.identifier, f.identifier_codespace,
            f.envelope, $1, $2, $3, $4, $1, null, f.valid_from, f.valid_to
       from fmap m join citydb.feature f on f.id = m.old_id`,
    [provenance.now, provenance.person, provenance.reason, provenance.lineage],
  );
  await tx.query(
    `create temp table gmap on commit drop as
     select g.id as old_id, nextval('citydb.geometry_data_seq') as new_id
       from citydb.geometry_data g join fmap m on m.old_id = g.feature_id order by g.id`,
  );
  await tx.query(
    `insert into citydb.geometry_data (id, geometry, implicit_geometry, geometry_properties, feature_id)
     select gm.new_id, g.geometry, g.implicit_geometry, g.geometry_properties, fm.new_id
       from gmap gm
       join citydb.geometry_data g on g.id = gm.old_id
       join fmap fm on fm.old_id = g.feature_id`,
  );
  await tx.query(
    `create temp table amap on commit drop as
     select a.id as old_id, nextval('citydb.appearance_seq') as new_id
       from citydb.appearance a join fmap m on m.old_id = a.feature_id order by a.id`,
  );
  await tx.query(
    `insert into citydb.appearance (id, objectid, identifier, identifier_codespace, theme,
            is_global, feature_id, implicit_geometry_id)
     select am.new_id, a.objectid, a.identifier, a.identifier_codespace, a.theme,
            a.is_global, fm.new_id, a.implicit_geometry_id
       from amap am
       join citydb.appearance a on a.id = am.old_id
       join fmap fm on fm.old_id = a.feature_id`,
  );
  await tx.query(
    `insert into citydb.appear_to_surface_data (id, appearance_id, surface_data_id)
     select nextval('citydb.appear_to_surface_data_seq'), am.new_id, x.surface_data_id
       from citydb.appear_to_surface_data x join amap am on am.old_id = x.appearance_id`,
  );
  // Surface data is shared; the new geometries get the same materials and textures.
  await tx.query(
    `insert into citydb.surface_data_mapping (surface_data_id, geometry_data_id, material_mapping,
            texture_mapping, world_to_texture_mapping, georeferenced_texture_mapping)
     select s.surface_data_id, gm.new_id, s.material_mapping, s.texture_mapping,
            s.world_to_texture_mapping, s.georeferenced_texture_mapping
       from citydb.surface_data_mapping s join gmap gm on gm.old_id = s.geometry_data_id`,
  );
  await tx.query(
    `create temp table pmap on commit drop as
     select p.id as old_id, nextval('citydb.property_seq') as new_id
       from citydb.property p join fmap m on m.old_id = p.feature_id order by p.id`,
  );
  const copied = PROPERTY_COLUMNS.map((c) =>
    c === "val_geometry_id"
      ? "coalesce(gm.new_id, p.val_geometry_id)"
      : c === "val_appearance_id"
        ? "coalesce(am.new_id, p.val_appearance_id)"
        : c === "val_feature_id"
          ? "coalesce(vf.new_id, p.val_feature_id)"
          : `p.${c}`,
  );
  await tx.query(
    `insert into citydb.property (id, feature_id, parent_id, ${PROPERTY_COLUMNS.join(", ")})
     select pm.new_id, fm.new_id, pp.new_id, ${copied.join(", ")}
       from pmap pm
       join citydb.property p on p.id = pm.old_id
       join fmap fm on fm.old_id = p.feature_id
       left join pmap pp on pp.old_id = p.parent_id
       left join gmap gm on gm.old_id = p.val_geometry_id
       left join amap am on am.old_id = p.val_appearance_id
       left join fmap vf on vf.old_id = p.val_feature_id`,
  );
  const { rows: mapped } = await tx.query<{ old_id: string; new_id: string }>(
    "select old_id::text, new_id::text from fmap",
  );
  return new Map(mapped.map((m) => [m.old_id, m.new_id]));
}

/**
 * Record every version, creation and lineage of the commit in the ledger and mark the change
 * set committed; `created` are the features the commit inserted.
 */
async function recordLedger(
  tx: Queryable,
  input: CommitInput,
  created: readonly CreatedFeature[],
): Promise<CommitResult> {
  const { rows: changes } = await tx.query<{
    objectid: string;
    previous_id: number;
    new_id: number | null;
  }>(
    `insert into epsq.feature_change (change_set_id, objectid, kind, previous_feature_id, new_feature_id)
     select $1, f.objectid, case when m.dropped then 'terminate' else 'modify' end, m.old_id,
            case when m.dropped then null else m.new_id end
       from fmap m join citydb.feature f on f.id = m.old_id
     returning objectid, previous_feature_id::int as previous_id, new_feature_id::int as new_id`,
    [input.changeSetId],
  );
  const { rows: creations } = await tx.query<{ objectid: string; id: number }>(
    `insert into epsq.feature_change (change_set_id, objectid, kind, previous_feature_id, new_feature_id)
     select $1, c.objectid, 'create', null, c.id
       from jsonb_to_recordset($2::jsonb) as c(objectid text, id bigint)
     returning objectid, new_feature_id::int as id`,
    [input.changeSetId, JSON.stringify(created)],
  );
  await tx.query(
    `insert into epsq.feature_lineage (change_set_id, objectid, derived_from)
     select $1, l.objectid, l.derived_from
       from jsonb_to_recordset($2::jsonb) as l(objectid text, derived_from text)`,
    [
      input.changeSetId,
      JSON.stringify([
        ...input.splits.flatMap((s) =>
          s.pieces.map((p) => ({ objectid: p.objectid, derived_from: s.feature.objectid })),
        ),
        ...input.merges.flatMap((m) =>
          m.merged.map((id) => ({ objectid: m.feature.objectid, derived_from: id })),
        ),
      ]),
    ],
  );
  const { rows: committed } = await tx.query<{ id: string }>(
    `update epsq.change_set set status = 'committed', committed_by = $2, committed_at = $3
      where id = $1 and status = 'validated' returning id`,
    [input.changeSetId, input.committer.id, input.now.toISOString()],
  );
  if (committed.length !== 1) return fail({ code: "not-validated" });

  return {
    ok: true,
    versions: changes.flatMap((v) =>
      v.new_id === null
        ? []
        : [{ objectid: v.objectid, previousId: v.previous_id, newId: v.new_id }],
    ),
    created: creations,
    terminated: changes.filter((v) => v.new_id === null).map((v) => v.objectid),
  };
}

/** The current top-level features that contain these rows, or are them. */
async function rootsOf(tx: Queryable, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const { rows } = await tx.query<{ id: string }>(
    `with recursive up (id, toplevel) as (
       select f.id, o.is_toplevel = 1
         from citydb.feature f join citydb.objectclass o on o.id = f.objectclass_id
        where f.id = any($1::bigint[])
       union
       select parent.id, o.is_toplevel = 1
         from up
         join citydb.property p on p.val_feature_id = up.id and p.val_relation_type = 1
         join citydb.feature parent on parent.id = p.feature_id and parent.termination_date is null
         join citydb.objectclass o on o.id = parent.objectclass_id
        where not up.toplevel)
     select distinct id::text from up where toplevel`,
    [ids],
  );
  return rows.map((r) => r.id);
}

/** Replace the edited properties' rows on the new versions. */
async function applyEdits(
  tx: Queryable,
  registry: Registry,
  edits: CommitInput["edits"],
  targets: readonly { id: string; objectid: string; class_name: string }[],
  newIdOf: ReadonlyMap<string, string>,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly error: CommitError }> {
  const ids = await idsByName(tx);
  const removals = new Map<string, string[]>();
  const trees: { featureId: string; objectid: string; property: string; row: PropertyRowInput }[] =
    [];

  for (const target of targets) {
    const featureId = newIdOf.get(target.id);
    if (featureId === undefined) throw new Error(`Feature ${target.id} was not copied`);
    const declared = effectiveProperties(registry, target.class_name) ?? [];
    for (const [property, values] of edits.get(target.objectid) ?? []) {
      const def = declared.find((p) => `${p.namespace}:${p.name}` === property);
      if (def === undefined) {
        const message = `${target.class_name} has no property ${property}.`;
        const problems = [{ code: "not-editable" as const, path: property, message }];
        return fail({ code: "invalid-edit", objectid: target.objectid, property, problems });
      }
      const problems: InputProblem[] = [];
      for (const value of values) {
        const built = toPropertyRows(registry, def, value);
        problems.push(...built.problems);
        trees.push({ featureId, objectid: target.objectid, property, row: built.rows });
      }
      if (problems.length > 0) {
        return fail({ code: "invalid-edit", objectid: target.objectid, property, problems });
      }
      removals.set(property, [...(removals.get(property) ?? []), featureId]);
    }
  }

  for (const [property, featureIds] of removals) {
    const [alias, name] = property.split(":");
    await tx.query(
      `with recursive doomed (id) as (
         select p.id from citydb.property p join citydb.namespace n on n.id = p.namespace_id
          where p.feature_id = any($1::bigint[]) and p.parent_id is null
            and n.alias = $2 and p.name = $3
         union all
         select p.id from citydb.property p join doomed d on p.parent_id = d.id)
       delete from citydb.property where id in (select id from doomed)`,
      [featureIds, alias, name],
    );
  }

  // A reference names a feature by objectid; it points at that feature's current row, the
  // newest when this commit has just copied it (ADR-0019).
  const references = (row: PropertyRowInput): string[] => [
    ...(row.reference === undefined ? [] : [row.reference]),
    ...row.children.flatMap(references),
  ];
  const named = [...new Set(trees.flatMap((t) => references(t.row)))];
  const { rows: current } = await tx.query<{ objectid: string; id: string }>(
    `select distinct on (objectid) objectid, id::text from citydb.feature
      where objectid = any($1) and termination_date is null order by objectid, id desc`,
    [named],
  );
  const rowOf = new Map(current.map((r) => [r.objectid, r.id]));
  for (const tree of trees) {
    const missing = references(tree.row).filter((id) => !rowOf.has(id));
    if (missing.length > 0) {
      const message = `${missing.join(", ")} ${missing.length > 1 ? "are" : "is"} not a current feature.`;
      const problems = [{ code: "invalid-value" as const, path: tree.property, message }];
      return fail({
        code: "invalid-edit",
        objectid: tree.objectid,
        property: tree.property,
        problems,
      });
    }
  }

  const flat: Record<string, unknown>[] = [];
  const count = (row: PropertyRowInput): number =>
    1 + row.children.reduce((n, c) => n + count(c), 0);
  const total = trees.reduce((n, t) => n + count(t.row), 0);
  if (total === 0) return { ok: true };
  const { rows: sequence } = await tx.query<{ id: string }>(
    "select nextval('citydb.property_seq')::text as id from generate_series(1, $1)",
    [total],
  );
  let next = 0;
  const take = () => {
    const id = sequence[next++]?.id;
    if (id === undefined) throw new Error("Ran out of property ids");
    return id;
  };
  const visit = (featureId: string, parentId: string | null, row: PropertyRowInput) => {
    const id = take();
    const namespaceId = ids.namespaces.get(row.namespace);
    const datatypeId = ids.datatypes.get(row.type);
    if (namespaceId === undefined || datatypeId === undefined) {
      throw new Error(`Registry and database disagree on ${row.namespace} or ${row.type}`);
    }
    flat.push({
      id,
      feature_id: featureId,
      parent_id: parentId,
      namespace_id: namespaceId,
      datatype_id: datatypeId,
      name: row.name,
      ...row.columns,
      ...(row.reference === undefined ? {} : { val_feature_id: rowOf.get(row.reference) }),
    });
    for (const child of row.children) visit(featureId, id, child);
  };
  for (const tree of trees) visit(tree.featureId, null, tree.row);

  const valueColumns = Object.keys(VALUE_COLUMNS);
  for (const row of flat) {
    const unknown = Object.keys(row).find((k) => k.startsWith("val_") && !valueColumns.includes(k));
    if (unknown !== undefined) throw new Error(`Edits cannot write ${unknown}`);
  }
  const recordColumns = Object.entries(VALUE_COLUMNS).map(([c, t]) => `${c} ${t}`);
  await tx.query(
    `insert into citydb.property (id, feature_id, parent_id, namespace_id, datatype_id, name,
            ${valueColumns.join(", ")})
     select id, feature_id, parent_id, namespace_id, datatype_id, name, ${valueColumns.join(", ")}
       from jsonb_to_recordset($1::jsonb) as r(id bigint, feature_id bigint, parent_id bigint,
            namespace_id integer, datatype_id integer, name text, ${recordColumns.join(", ")})`,
    [JSON.stringify(flat)],
  );
  return { ok: true };
}

const fail = (error: CommitError) => ({ ok: false as const, error });
