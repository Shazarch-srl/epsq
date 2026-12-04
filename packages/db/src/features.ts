/**
 * Read-only access to features. Every read of "the model" goes through CURRENT (ADR-0003).
 */
import type { ClassCount, FeatureDetail, FeatureSummary } from "@epsq/core";
import { isSubclass, type Registry } from "@epsq/schema";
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

/**
 * Current top-level features of one class, or of every class, whose name or objectid contains
 * `search` (case ignored) when given; named ones first, then by objectid.
 */
export async function listFeatures(
  db: Queryable,
  query: {
    readonly className?: string | undefined;
    readonly search?: string | undefined;
    readonly limit: number;
    readonly offset: number;
  },
): Promise<FeatureSummary[]> {
  const params: unknown[] = [query.limit, query.offset];
  const where = [CURRENT, "o.is_toplevel = 1"];
  if (query.className !== undefined) {
    params.push(query.className);
    where.push(`${CLASS_NAME} = $${params.length}`);
  }
  if (query.search !== undefined && query.search !== "") {
    params.push(`%${query.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    where.push(`(f.objectid ilike $${params.length} or ${DISPLAY_NAME} ilike $${params.length})`);
  }
  const { rows } = await db.query<SummaryRow>(
    `select * from (select ${SUMMARY} from ${FROM} where ${where.join(" and ")}) s
      order by s.name is null, s.name, s.objectid limit $1 offset $2`,
    params,
  );
  return rows.map(toSummary);
}

/**
 * One feature version (current or terminated) with its interpreted properties; codes without
 * a code space are read with the profile's `defaultCodeLists`.
 */
export async function getFeature(
  db: Queryable,
  registry: Registry,
  id: number,
  defaultCodeLists: Readonly<Record<string, string>> = {},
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

  // The features that contain this one (a building and its part, for a wall of the part),
  // each the version that contains it, outermost first.
  const ancestors = await db.query<SummaryRow>(
    `with recursive up (id, depth) as (
       select $1::bigint, 0
       union all
       select (select p.feature_id from citydb.property p
                where p.val_feature_id = up.id and p.val_relation_type = 1
                order by p.feature_id desc limit 1), up.depth + 1
         from up where up.id is not null and up.depth < 16)
     select ${SUMMARY} from up join ${FROM} on f.id = up.id
      where up.depth > 0 order by up.depth desc`,
    [id],
  );

  const bbox = feature.bbox;
  const summary = toSummary(feature);
  return {
    ...summary,
    ancestors: ancestors.rows.map(toSummary),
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
      defaultCodeLists,
    ),
  };
}

/** Which current top-level features a bulk edit applies to. */
export interface SelectionQuery {
  readonly className: string;
  /** Keep features by one top-level property, e.g. `bldg:function`. */
  readonly where?: {
    readonly property: string;
    /** Keep features with a value equal to this, compared as text; omitted: without the property. */
    readonly value?: string;
  };
  /** Most objectids returned; `total` still counts every match. */
  readonly limit: number;
}

/** Objectids of the current features a query selects, in objectid order, and how many match. */
export async function selectFeatures(
  db: Queryable,
  query: SelectionQuery,
): Promise<{ readonly total: number; readonly objectids: string[] }> {
  const params: unknown[] = [query.className, query.limit];
  let filter = "";
  if (query.where !== undefined) {
    const [alias, name] = query.where.property.split(":");
    params.push(alias, name);
    const has = `select 1 from citydb.property p join citydb.namespace pn on pn.id = p.namespace_id
       where p.feature_id = f.id and p.parent_id is null and pn.alias = $3 and p.name = $4`;
    if (query.where.value === undefined) {
      filter = `and not exists (${has})`;
    } else {
      params.push(query.where.value);
      filter = `and exists (${has} and coalesce(p.val_string, p.val_int::text, p.val_double::text,
        p.val_uri, to_char(p.val_timestamp, 'YYYY-MM-DD')) = $5)`;
    }
  }
  const { rows } = await db.query<{ objectid: string; total: number }>(
    `select f.objectid, count(*) over ()::int as total from ${FROM}
      where ${CURRENT} and o.is_toplevel = 1 and ${CLASS_NAME} = $1 ${filter}
      order by f.objectid limit $2`,
    params,
  );
  return { total: rows[0]?.total ?? 0, objectids: rows.map((r) => r.objectid) };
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

/** Qualified names of the top-level properties of each objectid's current version. */
export async function propertyNamesOf(
  db: Queryable,
  objectids: readonly string[],
): Promise<Map<string, Set<string>>> {
  const { rows } = await db.query<{ objectid: string; name: string }>(
    `select distinct f.objectid, pn.alias || ':' || p.name as name
       from citydb.feature f
       join citydb.property p on p.feature_id = f.id and p.parent_id is null
       join citydb.namespace pn on pn.id = p.namespace_id
      where ${CURRENT} and f.objectid = any($1)`,
    [objectids],
  );
  const names = new Map<string, Set<string>>();
  for (const r of rows) names.set(r.objectid, (names.get(r.objectid) ?? new Set()).add(r.name));
  return names;
}

/** How many current features of a class have a property the profile requires. */
export interface RequirementCount {
  readonly className: string;
  readonly property: string;
  readonly features: number;
  readonly missing: number;
}

/**
 * For each required property, per concrete class that must have it: how many current
 * features there are and how many lack the property (as a top-level property).
 */
export async function countMissing(
  db: Queryable,
  registry: Registry,
  required: readonly { readonly class: string; readonly properties: readonly string[] }[],
): Promise<RequirementCount[]> {
  const counts: RequirementCount[] = [];
  for (const requirement of required) {
    const classes = [...registry.classes.keys()].filter((c) =>
      isSubclass(registry, c, requirement.class),
    );
    for (const property of requirement.properties) {
      const [alias, name] = property.split(":");
      const { rows } = await db.query<{ class_name: string; features: number; missing: number }>(
        `select ${CLASS_NAME} as class_name, count(*)::int as features,
                count(*) filter (where not exists (
                  select 1 from citydb.property p join citydb.namespace pn on pn.id = p.namespace_id
                   where p.feature_id = f.id and p.parent_id is null
                     and pn.alias = $2 and p.name = $3))::int as missing
           from ${FROM}
          where ${CURRENT} and ${CLASS_NAME} = any($1)
          group by 1 order by 1`,
        [classes, alias, name],
      );
      counts.push(
        ...rows.map((r) => ({
          className: r.class_name,
          property,
          features: r.features,
          missing: r.missing,
        })),
      );
    }
  }
  return counts;
}
