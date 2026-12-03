/**
 * Insert created feature trees (ADR-0012) in the shape citydb-tool gives imports: a FEATURE
 * row per feature, a contains-relation PROPERTY per child, and per geometry a PROPERTY and a
 * GEOMETRY_DATA row with `geometry_properties`. Class and property names come from the tree
 * and are checked against the registry. Runs inside the commit's transaction.
 */
import type { NewFeature, NewGeometry, NewPolygon } from "@groma/core";
import { effectiveProperties, type PropertyDef, type Registry } from "@groma/schema";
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
  const checked = creations.map((c) => check(registry, c)).find((e) => e !== undefined);
  if (checked !== undefined) return { ok: false, error: checked };

  const objectids = creations.flatMap(allFeatures).map((f) => f.objectid);
  const { rows: taken } = await tx.query<{ objectid: string }>(
    "select distinct objectid from citydb.feature where objectid = any($1) and termination_date is null",
    [objectids],
  );
  if (taken.length > 0) {
    return {
      ok: false,
      error: { code: "objectid-taken", objectids: taken.map((t) => t.objectid) },
    };
  }

  const ids = await idsByName(tx);
  const created: CreatedFeature[] = [];
  for (const root of creations) await insertFeature(tx, registry, ids, root, provenance, created);
  return { ok: true, created };
}

/** Why a tree does not fit the registry, or undefined. */
function check(registry: Registry, feature: NewFeature): CreationError | undefined {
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
    if (!isA(registry, c.feature.className, def.target)) {
      return invalid(`${c.property} of ${feature.className} cannot hold a ${c.feature.className}.`);
    }
    const problem = check(registry, c.feature);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

async function insertFeature(
  tx: Queryable,
  registry: Registry,
  ids: Ids,
  feature: NewFeature,
  provenance: Provenance,
  created: CreatedFeature[],
): Promise<string> {
  const declared = effectiveProperties(registry, feature.className) ?? [];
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

  for (const g of feature.geometries) {
    const def = find(declared, g.property) as PropertyDef;
    const { rows: geometry } = await tx.query<{ id: string }>(
      `insert into citydb.geometry_data (geometry, geometry_properties, feature_id)
       values (st_setsrid(st_geomfromtext($1), (select srid from citydb.database_srs)), $2, $3)
       returning id::text`,
      [wkt(g.geometry), geometryProperties(g.geometry), id],
    );
    await insertProperty(tx, ids, id, def, { val_geometry_id: geometry[0]?.id, val_lod: g.lod });
  }
  for (const c of feature.children) {
    const def = find(declared, c.property) as PropertyDef;
    const childId = await insertFeature(tx, registry, ids, c.feature, provenance, created);
    await insertProperty(tx, ids, id, def, {
      val_feature_id: childId,
      val_relation_type: def.relationType === "contains" ? 1 : 0,
    });
  }
  return id;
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

function isA(registry: Registry, className: string, target: string): boolean {
  for (
    let c: string | undefined = className;
    c !== undefined;
    c = registry.classes.get(c)?.superclass
  ) {
    if (c === target) return true;
  }
  return false;
}

function required(map: ReadonlyMap<string, number>, key: string): number {
  const id = map.get(key);
  if (id === undefined) throw new Error(`Registry and database disagree on ${key}`);
  return id;
}

const allFeatures = (f: NewFeature): NewFeature[] => [
  f,
  ...f.children.flatMap((c) => allFeatures(c.feature)),
];

const allPolygons = (f: NewFeature): NewPolygon[] =>
  allFeatures(f).flatMap((x) => x.geometries.flatMap((g) => g.geometry.polygons));
