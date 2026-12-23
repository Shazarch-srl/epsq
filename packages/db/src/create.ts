/**
 * Insert created feature trees (ADR-0012) in the shape citydb-tool gives imports: a FEATURE
 * row per feature, a contains-relation PROPERTY per child, and per geometry a PROPERTY and a
 * GEOMETRY_DATA row with `geometry_properties`. Class and property names come from the tree
 * and are checked against the registry. Runs inside the commit's transaction.
 */
import { featureReferences, type NewFeature, type NewGeometry, type NewPolygon } from "@epsq/core";
import { effectiveProperties, isSubclass, type PropertyDef, type Registry } from "@epsq/schema";
import { currentAmong } from "./features.ts";
import { type Ids, idsByName } from "./ids.ts";
import type { Queryable } from "./queryable.ts";

export type CreationError =
  | { readonly code: "objectid-taken"; readonly objectids: readonly string[] }
  | { readonly code: "invalid-creation"; readonly objectid: string; readonly message: string };

/** A created feature's FEATURE id, for the ledger and for edits made in the same change set. */
export interface CreatedFeature {
  readonly objectid: string;
  readonly id: string;
  readonly className: string;
}

/** The change set's provenance, written on every created FEATURE row. */
export interface Provenance {
  readonly now: string;
  readonly person: string;
  readonly reason: string;
  readonly lineage: string;
}

/** 3DCityDB geometry type codes in `geometry_properties` (3DCityDB v5 geometry module). */
const POLYGON = 5;
const COMPOSITE_SURFACE = 6;
const MULTI_SURFACE = 8;
const SOLID = 9;

/** Geometry property targets (3DCityDB metadata) each kind of new geometry may fill. */
const GEOMETRY_TARGETS: Readonly<Record<NewGeometry["type"], readonly string[]>> = {
  Solid: ["core:AbstractSolid", "core:AbstractGeometry"],
  MultiSurface: ["core:MultiSurface", "core:AbstractGeometry"],
};

/** Insert every created tree; nothing is written when a check fails. */
export async function insertCreations(
  tx: Queryable,
  registry: Registry,
  creations: readonly NewFeature[],
  provenance: Provenance,
): Promise<
  | { readonly ok: true; readonly created: CreatedFeature[] }
  | { readonly ok: false; readonly error: CreationError }
> {
  if (creations.length === 0) return { ok: true, created: [] };
  const checked = creations.map((c) => checkTree(registry, c)).find((e) => e !== undefined);
  if (checked !== undefined) return { ok: false, error: checked };

  const taken = await takenObjectids(tx, creations.flatMap(allFeatures));
  if (taken !== undefined) return { ok: false, error: taken };

  const ids = await idsByName(tx);
  const created: CreatedFeature[] = [];
  for (const root of creations) await insertFeature(tx, registry, ids, root, provenance, created);
  const missing = await insertReferences(tx, registry, ids, creations, created);
  return missing === undefined ? { ok: true, created } : { ok: false, error: missing };
}

/**
 * Link the created features to those they name, once all are there: a file may name a feature
 * before giving it. Written as citydb-tool imports an xlink, with the property's own relation.
 */
async function insertReferences(
  tx: Queryable,
  registry: Registry,
  ids: Ids,
  creations: readonly NewFeature[],
  created: readonly CreatedFeature[],
): Promise<CreationError | undefined> {
  const references = creations.flatMap(featureReferences);
  if (references.length === 0) return undefined;
  const own = new Map(created.map((c) => [c.objectid, c]));
  const { rows } = await tx.query<CreatedFeature>(
    `select f.objectid, f.id::text as id, n.alias || ':' || c.classname as "className"
       from citydb.feature f
       join citydb.objectclass c on c.id = f.objectclass_id
       join citydb.namespace n on n.id = c.namespace_id
      where f.objectid = any($1) and f.termination_date is null`,
    [[...new Set(references.map((r) => r.objectid))].filter((id) => !own.has(id))],
  );
  const current = new Map(rows.map((r) => [r.objectid, r]));
  for (const { from, property, objectid } of references) {
    const target = own.get(objectid) ?? current.get(objectid);
    const invalid = (message: string): CreationError => ({
      code: "invalid-creation",
      objectid: from.objectid,
      message,
    });
    if (target === undefined) return invalid(`${objectid} is not a current feature.`);
    const def = find(effectiveProperties(registry, from.className) ?? [], property) as PropertyDef;
    if (!isSubclass(registry, target.className, def.target as string)) {
      return invalid(`${property} of ${from.className} cannot name a ${target.className}.`);
    }
    await insertRelation(tx, ids, own.get(from.objectid)?.id as string, def, target.id);
  }
  return undefined;
}

/** The error when some of these features' objectids belong to current features. */
export async function takenObjectids(
  tx: Queryable,
  features: readonly NewFeature[],
): Promise<CreationError | undefined> {
  const taken = await currentAmong(
    tx,
    features.map((f) => f.objectid),
  );
  return taken.length === 0 ? undefined : { code: "objectid-taken", objectids: taken };
}

/** Why a tree does not fit the registry, or undefined. */
export function checkTree(registry: Registry, feature: NewFeature): CreationError | undefined {
  const invalid = (message: string): CreationError => ({
    code: "invalid-creation",
    objectid: feature.objectid,
    message,
  });
  const klass = registry.classes.get(feature.className);
  if (klass === undefined || klass.isAbstract) {
    return invalid(`${feature.className} is not a class features can have.`);
  }
  const declared = effectiveProperties(registry, feature.className) ?? [];
  for (const g of feature.geometries) {
    const def = find(declared, g.property);
    if (def?.target === undefined || !GEOMETRY_TARGETS[g.geometry.type].includes(def.target)) {
      return invalid(`${feature.className} has no ${g.geometry.type} property ${g.property}.`);
    }
  }
  for (const c of feature.children) {
    const def = find(declared, c.property);
    if (def?.target === undefined || !registry.classes.has(def.target)) {
      return invalid(`${feature.className} has no feature property ${c.property}.`);
    }
    if (!isSubclass(registry, c.feature.className, def.target)) {
      return invalid(`${c.property} of ${feature.className} cannot hold a ${c.feature.className}.`);
    }
    const problem = checkTree(registry, c.feature);
    if (problem !== undefined) return problem;
  }
  for (const r of feature.references ?? []) {
    const target = find(declared, r.property)?.target;
    if (target === undefined || !registry.classes.has(target)) {
      return invalid(`${feature.className} has no feature property ${r.property}.`);
    }
  }
  const unknown = (feature.emptied ?? []).find((e) => find(declared, e) === undefined);
  if (unknown !== undefined) return invalid(`${feature.className} has no property ${unknown}.`);
  return undefined;
}

/** Insert a checked tree; its FEATURE id. */
export async function insertFeature(
  tx: Queryable,
  registry: Registry,
  ids: Ids,
  feature: NewFeature,
  provenance: Provenance,
  created: CreatedFeature[],
): Promise<string> {
  const polygons = allPolygons(feature);
  const { rows } = await tx.query<{ id: string }>(
    `insert into citydb.feature (objectclass_id, objectid, envelope, last_modification_date,
            updating_person, reason_for_update, lineage, creation_date)
     values ($1, $2, ${envelopeSql("$3")}, $4, $5, $6, $7, $4)
     returning id::text`,
    [
      required(ids.classes, feature.className),
      feature.objectid,
      JSON.stringify(polygons.flatMap((p) => p.exterior)),
      provenance.now,
      provenance.person,
      provenance.reason,
      provenance.lineage,
    ],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("FEATURE insert returned no id");
  created.push({ objectid: feature.objectid, id, className: feature.className });

  await insertGeometries(tx, registry, ids, id, feature);
  for (const c of feature.children) {
    await insertChild(tx, registry, ids, id, feature.className, c, provenance, created);
  }
  return id;
}

/** Insert a checked child tree under the feature `parentId`, of class `parentClass`. */
export async function insertChild(
  tx: Queryable,
  registry: Registry,
  ids: Ids,
  parentId: string,
  parentClass: string,
  child: NewFeature["children"][number],
  provenance: Provenance,
  created: CreatedFeature[],
): Promise<void> {
  const def = find(effectiveProperties(registry, parentClass) ?? [], child.property) as PropertyDef;
  const childId = await insertFeature(tx, registry, ids, child.feature, provenance, created);
  await insertRelation(tx, ids, parentId, def, childId);
}

const insertRelation = (
  tx: Queryable,
  ids: Ids,
  featureId: string,
  def: PropertyDef,
  targetId: string,
) =>
  insertProperty(tx, ids, featureId, def, {
    val_feature_id: targetId,
    val_relation_type: def.relationType === "contains" ? 1 : 0,
  });

/** Insert a checked tree's own geometries on the FEATURE row `featureId`. */
export async function insertGeometries(
  tx: Queryable,
  registry: Registry,
  ids: Ids,
  featureId: string,
  feature: NewFeature,
): Promise<void> {
  const declared = effectiveProperties(registry, feature.className) ?? [];
  for (const g of feature.geometries) {
    const def = find(declared, g.property) as PropertyDef;
    const { rows: geometry } = await tx.query<{ id: string }>(
      `insert into citydb.geometry_data (geometry, geometry_properties, feature_id)
       values (st_setsrid(st_geomfromtext($1), (select srid from citydb.database_srs)), $2, $3)
       returning id::text`,
      [wkt(g.geometry), geometryProperties(g.geometry), featureId],
    );
    await insertProperty(tx, ids, featureId, def, {
      val_geometry_id: geometry[0]?.id,
      val_lod: g.lod,
    });
  }
}

async function insertProperty(
  tx: Queryable,
  ids: Ids,
  featureId: string,
  def: PropertyDef,
  values: Record<string, string | number | undefined>,
) {
  const columns = Object.keys(values);
  await tx.query(
    `insert into citydb.property (feature_id, namespace_id, datatype_id, name, ${columns.join(", ")})
     values ($1, $2, $3, $4, ${columns.map((_, i) => `$${i + 5}`).join(", ")})`,
    [
      featureId,
      required(ids.namespaces, def.namespace),
      required(ids.datatypes, def.type ?? ""),
      def.name,
      ...Object.values(values),
    ],
  );
}

/**
 * The bounding-box polygon citydb-tool writes as `envelope`: (min x, min y, min z) →
 * (max x, min y, min z) → (max x, max y, max z) → (min x, max y, max z).
 */
function envelopeSql(points: string): string {
  return `(select st_setsrid(st_makepolygon(st_makeline(array[
            st_makepoint(min(x), min(y), min(z)), st_makepoint(max(x), min(y), min(z)),
            st_makepoint(max(x), max(y), max(z)), st_makepoint(min(x), max(y), max(z)),
            st_makepoint(min(x), min(y), min(z))])), (select srid from citydb.database_srs))
          from jsonb_to_recordset((select jsonb_agg(jsonb_build_object('x', p->0, 'y', p->1, 'z', p->2))
                                     from jsonb_array_elements(${points}::jsonb) p))
               as r(x double precision, y double precision, z double precision))`;
}

function wkt(geometry: NewGeometry): string {
  const ring = (points: NewPolygon["exterior"]) => `(${points.map((p) => p.join(" ")).join(",")})`;
  const polygon = (p: NewPolygon) =>
    `(${[p.exterior, ...(p.interiors ?? [])].map(ring).join(",")})`;
  const body = geometry.polygons.map(polygon).join(",");
  return geometry.type === "Solid" ? `POLYHEDRALSURFACE Z (${body})` : `MULTIPOLYGON Z (${body})`;
}

/** `geometry_properties` as the 3DCityDB v5 geometry module documents it. */
function geometryProperties(geometry: NewGeometry): string {
  if (geometry.type === "MultiSurface") {
    return JSON.stringify({
      type: MULTI_SURFACE,
      objectId: geometry.objectid,
      children: geometry.polygons.map((p, i) => ({
        type: POLYGON,
        objectId: p.objectid,
        geometryIndex: i,
      })),
    });
  }
  return JSON.stringify({
    type: SOLID,
    objectId: geometry.objectid,
    children: [
      { type: COMPOSITE_SURFACE, objectId: geometry.shellObjectid },
      ...geometry.polygons.map((p, i) => ({
        type: POLYGON,
        parent: 0,
        objectId: p.objectid,
        geometryIndex: i,
      })),
    ],
  });
}

const find = (declared: readonly PropertyDef[], qualified: string) =>
  declared.find((p) => `${p.namespace}:${p.name}` === qualified);

function required(map: ReadonlyMap<string, number>, key: string): number {
  const id = map.get(key);
  if (id === undefined) throw new Error(`Registry and database disagree on ${key}`);
  return id;
}

/** A tree's features, the root first. */
export const allFeatures = (f: NewFeature): NewFeature[] => [
  f,
  ...f.children.flatMap((c) => allFeatures(c.feature)),
];

const allPolygons = (f: NewFeature): NewPolygon[] =>
  allFeatures(f).flatMap((x) => x.geometries.flatMap((g) => g.geometry.polygons));
