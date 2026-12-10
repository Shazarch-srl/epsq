/**
 * Reshape a feature's new version (ADR-0017): runs inside the commit after the tree was copied
 * (ADR-0010), on the copy only. The tree says which contained features continue (same
 * objectid), which are new and, by leaving them out, which end.
 */
import type { NewFeature } from "@epsq/core";
import type { Registry } from "@epsq/schema";
import {
  allFeatures,
  type CreatedFeature,
  type CreationError,
  checkTree,
  insertChild,
  insertGeometries,
  type Provenance,
  takenObjectids,
} from "./create.ts";
import { idsByName } from "./ids.ts";
import type { Queryable } from "./queryable.ts";

/** A reshaped feature and the FEATURE id of its uncommitted copy. */
export interface ReshapeTarget {
  readonly tree: NewFeature;
  readonly copyId: string;
}

/**
 * Apply each tree to its copy: replace the geometry properties it names, continue, add and
 * remove contained features, and recompute envelopes. Returns the FEATURE ids of the copies
 * removed (their originals are terminated with the rest) and the features created.
 */
export async function applyReshapes(
  tx: Queryable,
  registry: Registry,
  targets: readonly ReshapeTarget[],
  provenance: Provenance,
): Promise<
  | {
      readonly ok: true;
      readonly removed: readonly string[];
      readonly created: readonly CreatedFeature[];
    }
  | { readonly ok: false; readonly error: CreationError }
> {
  if (targets.length === 0) return { ok: true, removed: [], created: [] };
  const problem = targets.map((t) => checkTree(registry, t.tree)).find((e) => e !== undefined);
  if (problem !== undefined) return { ok: false, error: problem };
  const ids = await idsByName(tx);
  const removed: string[] = [];
  const created: CreatedFeature[] = [];

  const reshape = async (tree: NewFeature, copyId: string): Promise<CreationError | undefined> => {
    const { rows: own } = await tx.query<{ class_name: string }>(
      `select n.alias || ':' || o.classname as class_name
         from citydb.feature f
         join citydb.objectclass o on o.id = f.objectclass_id
         join citydb.namespace n on n.id = o.namespace_id
        where f.id = $1`,
      [copyId],
    );
    if (own[0]?.class_name !== tree.className) {
      const message = `A reshape keeps the class: ${tree.objectid} is a ${own[0]?.class_name}.`;
      return { code: "invalid-creation", objectid: tree.objectid, message };
    }
    await dropProperties(tx, copyId, [
      ...new Set([...tree.geometries.map((g) => g.property), ...(tree.emptied ?? [])]),
    ]);
    await insertGeometries(tx, registry, ids, copyId, tree);

    const { rows: current } = await tx.query<{ property: string; id: string; objectid: string }>(
      `select n.alias || ':' || p.name as property, c.id::text, c.objectid
         from citydb.property p
         join citydb.namespace n on n.id = p.namespace_id
         join citydb.feature c on c.id = p.val_feature_id
        where p.feature_id = $1 and p.parent_id is null and p.val_relation_type = 1
        order by p.id`,
      [copyId],
    );
    const used = new Set([...tree.children.map((c) => c.property), ...(tree.emptied ?? [])]);
    const listed = new Set(tree.children.map((c) => c.feature.objectid));
    const left = current.filter((c) => used.has(c.property) && !listed.has(c.objectid));
    removed.push(
      ...(await removeCopies(
        tx,
        left.map((c) => c.id),
      )),
    );
    const fresh: NewFeature["children"][number][] = [];
    for (const child of tree.children) {
      const copy = current.find(
        (c) => c.property === child.property && c.objectid === child.feature.objectid,
      );
      if (copy === undefined) {
        fresh.push(child);
        continue;
      }
      const error = await reshape(child.feature, copy.id);
      if (error !== undefined) return error;
    }
    const taken = await takenObjectids(
      tx,
      fresh.flatMap((c) => allFeatures(c.feature)),
    );
    if (taken !== undefined) return taken;
    for (const child of fresh) {
      await insertChild(tx, registry, ids, copyId, tree.className, child, provenance, created);
    }
    return undefined;
  };

  for (const { tree, copyId } of targets) {
    const error = await reshape(tree, copyId);
    if (error !== undefined) return { ok: false, error };
    if (tree.endsBelowLod !== undefined) await endLowerLods(tx, copyId, tree.endsBelowLod);
    await recomputeEnvelopes(tx, copyId);
  }
  return { ok: true, removed, created };
}

/**
 * Remove a copy's top-level properties of these names that hold no feature, with the geometry
 * they hold; contained features end as the tree says.
 */
async function dropProperties(tx: Queryable, featureId: string, names: readonly string[]) {
  if (names.length === 0) return;
  const { rows } = await tx.query<{ id: string; geometry: string | null }>(
    `select p.id::text, p.val_geometry_id::text as geometry
       from citydb.property p join citydb.namespace n on n.id = p.namespace_id
      where p.feature_id = $1 and p.parent_id is null and p.val_feature_id is null
        and n.alias || ':' || p.name = any($2)`,
    [featureId, names],
  );
  const geometries = rows.flatMap((r) => (r.geometry === null ? [] : [r.geometry]));
  await tx.query("delete from citydb.property where id = any($1::bigint[])", [
    rows.map((r) => r.id),
  ]);
  await deleteGeometries(tx, geometries);
}

/**
 * Remove every geometry below `lod` from a reshaped copy and the features it holds, which the
 * tree has already settled (ADR-0029): their earlier versions keep them.
 */
async function endLowerLods(tx: Queryable, featureId: string, lod: string) {
  const { rows } = await tx.query<{ id: string; geometry: string | null }>(
    `with recursive tree (id) as (
       select $1::bigint
       union
       select p.val_feature_id from tree t
         join citydb.property p on p.feature_id = t.id and p.val_relation_type = 1)
     select p.id::text, p.val_geometry_id::text as geometry
       from tree t join citydb.property p on p.feature_id = t.id
      where p.val_lod < $2 and (p.val_geometry_id is not null or p.val_implicitgeom_id is not null)`,
    [featureId, lod],
  );
  await tx.query("delete from citydb.property where id = any($1::bigint[])", [
    rows.map((r) => r.id),
  ]);
  await deleteGeometries(
    tx,
    rows.flatMap((r) => (r.geometry === null ? [] : [r.geometry])),
  );
}

async function deleteGeometries(tx: Queryable, ids: readonly string[]) {
  if (ids.length === 0) return;
  await tx.query(
    "delete from citydb.surface_data_mapping where geometry_data_id = any($1::bigint[])",
    [ids],
  );
  await tx.query("delete from citydb.geometry_data where id = any($1::bigint[])", [ids]);
}

/**
 * Delete uncommitted copies with everything they contain, and the properties pointing at them;
 * the FEATURE ids deleted, the whole subtree's.
 */
export async function removeCopies(tx: Queryable, roots: readonly string[]): Promise<string[]> {
  if (roots.length === 0) return [];
  const { rows } = await tx.query<{ id: string }>(
    `with recursive tree (id) as (
       select unnest($1::bigint[])
       union
       select p.val_feature_id from tree t
         join citydb.property p on p.feature_id = t.id and p.val_relation_type = 1)
     select id::text from tree`,
    [roots],
  );
  const ids = rows.map((r) => r.id);
  // A copy that relates to a removed one (a group to a merged member) keeps the original row,
  // which the commit terminates: the reference stays, at the member's last version.
  await tx.query(
    `update citydb.property p set val_feature_id = m.old_id
       from pg_temp.fmap m
      where m.new_id = p.val_feature_id and p.val_relation_type = 0
        and p.val_feature_id = any($1::bigint[])`,
    [ids],
  );
  const { rows: geometries } = await tx.query<{ id: string }>(
    "select id::text from citydb.geometry_data where feature_id = any($1::bigint[])",
    [ids],
  );
  await tx.query(
    `delete from citydb.property
      where feature_id = any($1::bigint[]) or val_feature_id = any($1::bigint[])`,
    [ids],
  );
  await deleteGeometries(
    tx,
    geometries.map((g) => g.id),
  );
  await tx.query(
    `delete from citydb.appear_to_surface_data
      where appearance_id in (select id from citydb.appearance where feature_id = any($1::bigint[]))`,
    [ids],
  );
  await tx.query("delete from citydb.appearance where feature_id = any($1::bigint[])", [ids]);
  await tx.query("delete from citydb.feature where id = any($1::bigint[])", [ids]);
  return ids;
}

/**
 * The envelope of a reshaped copy and of the copies containing it, from the geometry of
 * everything they contain, as citydb-tool writes it: (min x, min y, min z) → (max x, min y,
 * min z) → (max x, max y, max z) → (min x, max y, max z).
 */
export async function recomputeEnvelopes(tx: Queryable, featureId: string) {
  await tx.query(
    `with recursive up (id) as (
       select $1::bigint
       union
       select p.feature_id from up
         join citydb.property p on p.val_feature_id = up.id and p.val_relation_type = 1
         join citydb.feature f on f.id = p.feature_id and f.termination_date is null)
     update citydb.feature f
        set envelope = coalesce((
          with recursive down (id) as (
            select f.id
            union
            select p.val_feature_id from down
              join citydb.property p on p.feature_id = down.id and p.val_relation_type = 1)
          select st_setsrid(st_makepolygon(st_makeline(array[
                   st_makepoint(st_xmin(b), st_ymin(b), st_zmin(b)),
                   st_makepoint(st_xmax(b), st_ymin(b), st_zmin(b)),
                   st_makepoint(st_xmax(b), st_ymax(b), st_zmax(b)),
                   st_makepoint(st_xmin(b), st_ymax(b), st_zmax(b)),
                   st_makepoint(st_xmin(b), st_ymin(b), st_zmin(b))])),
                 (select srid from citydb.database_srs))
            from (select st_3dextent(g.geometry) as b from citydb.geometry_data g
                   where g.feature_id in (select id from down)) e
           where b is not null), f.envelope)
      where f.id in (select id from up)`,
    [featureId],
  );
}
