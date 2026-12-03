/**
 * Read-only access to features. Every read of "the model" goes through CURRENT (ADR-0003).
 */
import type { ClassCount, FeatureDetail, FeatureSummary } from "@groma/core";
import type { Registry } from "@groma/schema";
import { interpretProperties, type PropertyRow } from "./interpret.ts";
import type { Queryable } from "./queryable.ts";

/** Current versions only. The single definition of "current" for all reads. */
export const CURRENT = "f.termination_date is null";

const FROM = `citydb.feature f
  join citydb.objectclass o on o.id = f.objectclass_id
  join citydb.namespace n on n.id = o.namespace_id`;
const CLASS_NAME = "n.alias || ':' || o.classname";

/**
 * Display label: CityGML `core:name` (AbstractObject.name), first value.
 * The one property name this layer knows; everything else comes from the registry.
 */
const DISPLAY_NAME = `(select p.val_string from citydb.property p
    join citydb.namespace pn on pn.id = p.namespace_id
   where p.feature_id = f.id and p.parent_id is null and pn.alias = 'core' and p.name = 'name'
   order by p.id limit 1)`;

const SUMMARY = `f.id::int as id, f.objectid, ${CLASS_NAME} as class_name, ${DISPLAY_NAME} as name`;

interface SummaryRow {
  readonly id: number;
  readonly objectid: string;
  readonly class_name: string;
  readonly name: string | null;
}

/** Number of current top-level features per class. */
export async function countByClass(db: Queryable): Promise<ClassCount[]> {
  const { rows } = await db.query<{ class_name: string; count: number }>(
    `select ${CLASS_NAME} as class_name, count(*)::int as count
       from ${FROM}
      where ${CURRENT} and o.is_toplevel = 1
      group by 1 order by 1`,
  );
  return rows.map((r) => ({ className: r.class_name, count: r.count }));
}

/** Current features of one class, ordered by objectid. */
export async function listFeatures(
  db: Queryable,
  query: { readonly className: string; readonly limit: number; readonly offset: number },
): Promise<FeatureSummary[]> {
  const { rows } = await db.query<SummaryRow>(
    `select ${SUMMARY} from ${FROM}
      where ${CURRENT} and ${CLASS_NAME} = $1
      order by f.objectid limit $2 offset $3`,
    [query.className, query.limit, query.offset],
  );
  return rows.map(toSummary);
}

/** One feature version (current or terminated) with its interpreted properties. */
export async function getFeature(
  db: Queryable,
  registry: Registry,
  id: number,
): Promise<FeatureDetail | undefined> {
  const { rows } = await db.query<
    SummaryRow & {
      identifier: string | null;
      creation_date: Date | null;
      termination_date: Date | null;
      valid_from: Date | null;
      valid_to: Date | null;
      last_modification_date: Date | null;
      updating_person: string | null;
      reason_for_update: string | null;
      lineage: string | null;
      bbox: number[] | null;
    }
  >(
    `select ${SUMMARY}, f.identifier, f.creation_date, f.termination_date, f.valid_from,
            f.valid_to, f.last_modification_date, f.updating_person, f.reason_for_update,
            f.lineage,
            case when f.envelope is null then null else array[
              st_xmin(f.envelope), st_ymin(f.envelope), st_zmin(f.envelope),
              st_xmax(f.envelope), st_ymax(f.envelope), st_zmax(f.envelope)] end as bbox
       from ${FROM} where f.id = $1`,
    [id],
  );
  const feature = rows[0];
  if (feature === undefined) return undefined;

  const properties = await db.query<PropertyRow>(
    `select p.*, p.id::int as id, p.parent_id::int as parent_id,
            p.val_feature_id::int as val_feature_id, p.val_geometry_id::int as val_geometry_id,
            p.val_address_id::int as val_address_id, n.alias as namespace,
            dn.alias || ':' || d.typename as type_name
       from citydb.property p
       join citydb.namespace n on n.id = p.namespace_id
       left join citydb.datatype d on d.id = p.datatype_id
       left join citydb.namespace dn on dn.id = d.namespace_id
      where p.feature_id = $1
      order by p.id`,
    [id],
  );
  const referencedIds = properties.rows.flatMap((r) =>
    r.val_feature_id === null ? [] : [r.val_feature_id],
  );
  const referenced = await db.query<SummaryRow>(
    `select ${SUMMARY} from ${FROM} where f.id = any($1::bigint[])`,
    [referencedIds],
  );

  const bbox = feature.bbox;
  const summary = toSummary(feature);
  return {
    ...summary,
    ...optional("identifier", feature.identifier),
    ...optional("classDescription", registry.classes.get(summary.className)?.description),
    ...(bbox === null || bbox.some((v) => v === null)
      ? {}
      : {
          envelope: {
            min: [bbox[0], bbox[1], bbox[2]] as [number, number, number],
            max: [bbox[3], bbox[4], bbox[5]] as [number, number, number],
          },
        }),
    provenance: {
      ...optional("creationDate", feature.creation_date?.toISOString()),
      ...optional("terminationDate", feature.termination_date?.toISOString()),
      ...optional("validFrom", feature.valid_from?.toISOString()),
      ...optional("validTo", feature.valid_to?.toISOString()),
      ...optional("lastModificationDate", feature.last_modification_date?.toISOString()),
      ...optional("updatingPerson", feature.updating_person),
      ...optional("reasonForUpdate", feature.reason_for_update),
      ...optional("lineage", feature.lineage),
    },
    properties: interpretProperties(
      registry,
      summary.className,
      properties.rows,
      new Map(referenced.rows.map((r) => [r.id, toSummary(r)])),
    ),
  };
}

/** Class of the current version of each objectid; objectids without one are left out. */
export async function classesOf(
  db: Queryable,
  objectids: readonly string[],
): Promise<Map<string, string>> {
  const { rows } = await db.query<{ objectid: string; class_name: string }>(
    `select f.objectid, ${CLASS_NAME} as class_name from ${FROM}
      where ${CURRENT} and f.objectid = any($1)`,
    [objectids],
  );
  return new Map(rows.map((r) => [r.objectid, r.class_name]));
}

function toSummary(row: SummaryRow): FeatureSummary {
  return {
    id: row.id,
    objectid: row.objectid,
    className: row.class_name,
    ...optional("name", row.name),
  };
}

function optional<K extends string, V>(key: K, value: V | null | undefined) {
  return (value === null || value === undefined ? {} : { [key]: value }) as Partial<Record<K, V>>;
}
