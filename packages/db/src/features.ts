/**
 * Read-only access to features. Every read of "the model" goes through CURRENT (ADR-0003).
 */
import type {
  AttributeCondition,
  ClassCount,
  FeatureDetail,
  FeatureQuery,
  FeatureSummary,
} from "@epsq/core";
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

/**
 * Features with a name matching an ILIKE pattern, as one semi-join over the name rows:
 * matching through DISPLAY_NAME runs a subquery per feature (and wakes PostgreSQL's JIT).
 */
const NAMED_LIKE = (pattern: string) => `f.id in (select p.feature_id from citydb.property p
    join citydb.namespace pn on pn.id = p.namespace_id
   where p.parent_id is null and pn.alias = 'core' and p.name = 'name'
     and p.val_string ilike ${pattern})`;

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
    params.push(containing(query.search));
    const like = `$${params.length}`;
    where.push(`(f.objectid ilike ${like} or ${NAMED_LIKE(like)})`);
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
  registry: Registry,
  query: SelectionQuery,
): Promise<{ readonly total: number; readonly objectids: string[] }> {
  const where = query.where;
  const found = await findFeatures(
    db,
    registry,
    {
      className: query.className,
      ...(where === undefined
        ? {}
        : {
            where: [
              where.value === undefined
                ? { property: where.property, op: "missing" }
                : { property: where.property, op: "=", value: where.value },
            ],
          }),
    },
    { limit: query.limit, offset: 0, names: false },
  );
  return { total: found.total, objectids: found.features.map((f) => f.objectid) };
}

/** A property row's value as text: codes, numbers, URIs and dates (as YYYY-MM-DD). */
const TEXT = (p: string) =>
  `coalesce(${p}.val_string, ${p}.val_int::text, ${p}.val_double::text, ${p}.val_uri,
            to_char(${p}.val_timestamp, 'YYYY-MM-DD'))`;
const NUMBER = (p: string) => `coalesce(${p}.val_double, ${p}.val_int::float8)`;

/** `%text%` for ILIKE, with LIKE's own signs (backslash, percent, underscore) taken literally. */
const containing = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Current features matching every criterion of `query` (roadmap R1): a page of them in
 * objectid order, named unless `names` is false, and how many match in all.
 */
export async function findFeatures(
  db: Queryable,
  registry: Registry,
  query: FeatureQuery,
  page: { readonly limit: number; readonly offset: number; readonly names?: boolean },
): Promise<{ readonly total: number; readonly features: FeatureSummary[] }> {
  const params: unknown[] = [page.limit, page.offset];
  const param = (value: unknown) => `$${params.push(value)}`;
  const where = [CURRENT];

  const className = query.className;
  if (className === undefined) {
    where.push("o.is_toplevel = 1");
  } else {
    const classes = [...registry.classes.keys()].filter((c) => isSubclass(registry, c, className));
    where.push(`${CLASS_NAME} = any(${param(classes)}::text[])`);
  }
  if (query.text !== undefined) {
    const like = param(containing(query.text));
    where.push(`(f.objectid ilike ${like} or f.identifier ilike ${like} or ${NAMED_LIKE(like)})`);
  }
  for (const condition of query.where ?? []) where.push(conditionSql(condition, param));
  const area = query.area;
  if (area !== undefined) {
    const srid = "(select srid from citydb.database_srs)";
    if ("bbox" in area) {
      const [minX, minY, maxX, maxY] = area.bbox.map(param);
      where.push(`f.envelope && st_makeenvelope(${minX}, ${minY}, ${maxX}, ${maxY}, ${srid})`);
    } else {
      const ring = [...area.ring, ...area.ring.slice(0, 1)];
      const wkt = `POLYGON((${ring.map(([x, y]) => `${x} ${y}`).join(", ")}))`;
      // A drawn outline may cross itself: made valid rather than refused by GEOS.
      const shape = `st_makevalid(st_geomfromtext(${param(wkt)}, ${srid}))`;
      where.push(`f.envelope && ${shape} and st_intersects(st_force2d(f.envelope), ${shape})`);
    }
  }

  // Names are read for the page only: a subquery per row would be one per match otherwise.
  const { rows } = await db.query<SummaryRow & { total: number }>(
    `select f.id, f.objectid, f.class_name, f.total,
            ${page.names === false ? "null" : DISPLAY_NAME} as name
       from (select f.id::int as id, f.objectid, ${CLASS_NAME} as class_name,
                    count(*) over ()::int as total
               from ${FROM} where ${where.join(" and ")}
              order by f.objectid limit $1 offset $2) f
      order by f.objectid`,
    params,
  );
  return { total: rows[0]?.total ?? 0, features: rows.map(toSummary) };
}

/** An attribute condition as SQL on the feature `f`, its values passed through `param`. */
function conditionSql(c: AttributeCondition, param: (value: unknown) => string): string {
  const [top = "", part] = c.property.split("/");
  const named = (alias: string, qualified: string) => {
    const [ns, name] = qualified.split(":");
    return `${alias}n.alias = ${param(ns)} and ${alias}.name = ${param(name)}`;
  };
  // The value compared is the property's own (p), or that of its part (q).
  const v = part === undefined ? "p" : "q";
  const value =
    c.op === "present" || c.op === "missing"
      ? ""
      : c.op === "contains"
        ? `and ${TEXT(v)} ilike ${param(containing(c.value ?? ""))}`
        : c.op === "=" || c.op === "!="
          ? `and ${TEXT(v)} ${c.op === "=" ? "=" : "<>"} ${param(c.value)}`
          : `and ${NUMBER(v)} ${c.op} ${param(Number(c.value))}::float8`;
  const partJoin =
    part === undefined
      ? ""
      : `join citydb.property q on q.parent_id = p.id
         join citydb.namespace qn on qn.id = q.namespace_id and ${named("q", part)}`;
  const has = `select 1 from citydb.property p
       join citydb.namespace pn on pn.id = p.namespace_id ${partJoin}
      where p.feature_id = f.id and p.parent_id is null and ${named("p", top)} ${value}`;
  return c.op === "missing" ? `not exists (${has})` : `exists (${has})`;
}

/** Distinct values listed for an attribute that has no more than this many. */
const LISTED_VALUES = 20;

/**
 * Attributes the current features of a class (with its subclasses; every top-level class
 * without one) have values for, as a find condition names them: top-level properties with a
 * value, and parts of the others (`con:height/con:value`). Generic attributes included, since
 * they are read from the data, not the registry. Values are listed when there are few.
 */
export async function attributesOf(
  db: Queryable,
  registry: Registry,
  className: string | undefined,
): Promise<AttributeInUse[]> {
  const params: unknown[] = [];
  const classes =
    className === undefined
      ? "o.is_toplevel = 1"
      : `${CLASS_NAME} = any($${params.push(
          [...registry.classes.keys()].filter((c) => isSubclass(registry, c, className)),
        )}::text[])`;
  // `v` is the row whose value counts: the property's own, or its part's.
  const { rows } = await db.query<{
    property: string;
    features: number;
    numeric: boolean;
    values: string[] | null;
  }>(
    `select a.property, count(distinct a.feature_id)::int as features,
            bool_and(a.number is not null) as numeric,
            case when count(distinct a.text) <= ${LISTED_VALUES}
                 then array_agg(distinct a.text order by a.text) end as values
       from (select f.id as feature_id,
                    pn.alias || ':' || p.name || coalesce('/' || qn.alias || ':' || q.name, '')
                      as property,
                    ${TEXT("v")} as text, ${NUMBER("v")} as number
               from ${FROM}
               join citydb.property p on p.feature_id = f.id and p.parent_id is null
               join citydb.namespace pn on pn.id = p.namespace_id
               left join citydb.property q on q.parent_id = p.id
               left join citydb.namespace qn on qn.id = q.namespace_id
               cross join lateral (select case when q.id is null then p else q end as v) r
               cross join lateral (select (r.v).*) v
              where ${CURRENT} and ${classes}) a
      where a.text is not null
      group by a.property order by a.property`,
    params,
  );
  return rows.map((r) => ({
    property: r.property,
    features: r.features,
    numeric: r.numeric,
    ...(r.values === null ? {} : { values: r.values }),
  }));
}

/** An attribute with values in the data, as `attributesOf` finds it. */
export interface AttributeInUse {
  /** As a find condition names it: `bldg:function`, `con:height/con:value`. */
  readonly property: string;
  /** How many features have a value for it. */
  readonly features: number;
  /** Every value is a number, so `<`…`>=` apply. */
  readonly numeric: boolean;
  /** Its distinct values, when there are few. */
  readonly values?: readonly string[];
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
