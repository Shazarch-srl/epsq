/**
 * The pieces of a split (ADR-0018): inserted next to the continuing feature's uncommitted copy,
 * under the same parent by the same property, and given its attributes. Runs inside the commit
 * after the copy was reshaped to the continuing piece.
 */
import type { NewFeature } from "@epsq/core";
import type { Registry } from "@epsq/schema";
import { PROPERTY_COLUMNS } from "./commit.ts";
import {
  allFeatures,
  type CreatedFeature,
  type CreationError,
  checkTree,
  insertChild,
  insertFeature,
  type Provenance,
  takenObjectids,
} from "./create.ts";
import { idsByName } from "./ids.ts";
import type { Queryable } from "./queryable.ts";

/** A split feature's pieces and the FEATURE id of the continuing feature's copy. */
export interface PieceTarget {
  readonly feature: NewFeature;
  readonly pieces: readonly NewFeature[];
  /** Properties the pieces do not inherit (ADR-0018, option ii). */
  readonly notInherited: readonly string[];
  readonly copyId: string;
}

/** Insert every piece with its inherited attributes; the features created. */
export async function insertPieces(
  tx: Queryable,
  registry: Registry,
  targets: readonly PieceTarget[],
  provenance: Provenance,
): Promise<
  | { readonly ok: true; readonly created: readonly CreatedFeature[] }
  | { readonly ok: false; readonly error: CreationError }
> {
  if (targets.length === 0) return { ok: true, created: [] };
  for (const { feature, pieces } of targets) {
    const other = pieces.find((p) => p.className !== feature.className);
    if (other !== undefined) {
      const message = `A piece of ${feature.objectid} is a ${feature.className}, as it is.`;
      return { ok: false, error: { code: "invalid-creation", objectid: other.objectid, message } };
    }
    const problem = pieces.map((p) => checkTree(registry, p)).find((e) => e !== undefined);
    if (problem !== undefined) return { ok: false, error: problem };
  }
  const taken = await takenObjectids(
    tx,
    targets.flatMap((t) => t.pieces.flatMap(allFeatures)),
  );
  if (taken !== undefined) return { ok: false, error: taken };

  const ids = await idsByName(tx);
  const created: CreatedFeature[] = [];
  for (const { pieces, notInherited, copyId } of targets) {
    // The copy's container, if it has one: a part's building, by the property holding it.
    const { rows } = await tx.query<{ id: string; class_name: string; property: string }>(
      `select f.id::text, n.alias || ':' || o.classname as class_name,
              pn.alias || ':' || p.name as property
         from citydb.property p
         join citydb.namespace pn on pn.id = p.namespace_id
         join citydb.feature f on f.id = p.feature_id
         join citydb.objectclass o on o.id = f.objectclass_id
         join citydb.namespace n on n.id = o.namespace_id
        where p.val_feature_id = $1 and p.val_relation_type = 1`,
      [copyId],
    );
    const parent = rows[0];
    for (const piece of pieces) {
      if (parent === undefined) {
        await insertFeature(tx, registry, ids, piece, provenance, created);
      } else {
        const child = { property: parent.property, feature: piece };
        await insertChild(
          tx,
          registry,
          ids,
          parent.id,
          parent.class_name,
          child,
          provenance,
          created,
        );
      }
      const pieceId = created.find((c) => c.objectid === piece.objectid)?.id;
      if (pieceId === undefined) throw new Error(`Piece ${piece.objectid} was not inserted`);
      await inherit(tx, copyId, pieceId, notInherited);
    }
  }
  return { ok: true, created };
}

/**
 * Copy a feature's attributes to a piece: its top-level properties with what they nest,
 * except geometry, appearances, addresses, contained or referenced features, and the
 * properties named in `notInherited`.
 */
async function inherit(
  tx: Queryable,
  fromId: string,
  toId: string,
  notInherited: readonly string[],
) {
  const columns = PROPERTY_COLUMNS.join(", ");
  await tx.query(
    `with recursive source (id) as (
       select p.id
         from citydb.property p join citydb.namespace n on n.id = p.namespace_id
        where p.feature_id = $1 and p.parent_id is null
          and p.val_geometry_id is null and p.val_implicitgeom_id is null
          and p.val_appearance_id is null and p.val_address_id is null
          and p.val_feature_id is null and not (n.alias || ':' || p.name = any($3))
       union all
       select c.id from citydb.property c join source s on c.parent_id = s.id),
     ids as materialized (
       select id as old_id, nextval('citydb.property_seq') as new_id from source order by id)
     insert into citydb.property (id, feature_id, parent_id, ${columns})
     select m.new_id, $2, pm.new_id, ${PROPERTY_COLUMNS.map((c) => `p.${c}`).join(", ")}
       from ids m
       join citydb.property p on p.id = m.old_id
       left join ids pm on pm.old_id = p.parent_id`,
    [fromId, toId, notInherited],
  );
}
