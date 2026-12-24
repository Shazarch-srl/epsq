/**
 * Read-only access to features. Every read of "the model" goes through CURRENT (ADR-0003).
 */
import type { ClassCount, FeatureDetail, FeatureSummary } from "@epsq/core";
import type { Registry } from "@epsq/schema";
import { interpretProperties, type PropertyRow } from "./interpret.ts";
import type { Queryable } from "./queryable.ts";

/** Current versions only. The single definition of "current" for all reads. */
export const CURRENT = "f.termination_date is null";

/** SQL: features `f` with their class `o` and its namespace `n`, for CLASS_NAME. */
export const FROM = `citydb.feature f
  join citydb.objectclass o on o.id = f.objectclass_id
  join citydb.namespace n on n.id = o.namespace_id`;
/** SQL: the qualified class name of a feature read FROM. */
export const CLASS_NAME = "n.alias || ':' || o.classname";

/**
 * Display label: CityGML `core:name` (AbstractObject.name), first value.
 * The one property name this layer knows; everything else comes from the registry.
 */
export const DISPLAY_NAME = `(select p.val_string from citydb.property p
    join citydb.namespace pn on pn.id = p.namespace_id
   where p.feature_id = f.id and p.parent_id is null and pn.alias = 'core' and p.name = 'name'
   order by p.id limit 1)`;

/**
 * Ids of the features with a name matching an ILIKE pattern, read from the name rows:
 * matching through DISPLAY_NAME runs a subquery per feature (and wakes PostgreSQL's JIT).
 */
const NAMED = (pattern: string) => `select p.feature_id from citydb.property p
    join citydb.namespace pn on pn.id = p.namespace_id
   where p.parent_id is null and pn.alias = 'core' and p.name = 'name'
     and p.val_string ilike ${pattern}`;

const SUMMARY = `f.id::int as id, f.objectid, ${CLASS_NAME} as class_name, ${DISPLAY_NAME} as name`;

/** A row read with SUMMARY. */
export interface SummaryRow {
  readonly id: number;
  readonly objectid: string;
  readonly class_name: string;
  readonly name: string | null;
}

/** Number of current top-level features per class. */
export async function countByClass(db: Queryable): Promise<ClassCount[]> {
  const { rows } = await db.query<{ class_name: string; count: number; ade: string | null }>(
    `select ${CLASS_NAME} as class_name, count(*)::int as count, a.name as ade
       from ${FROM}
       left join citydb.ade a on a.id = o.ade_id
      where ${CURRENT} and o.is_toplevel = 1
      group by 1, 3 order by 1`,
  );
  return rows.map((r) => ({
    className: r.class_name,
    count: r.count,
    ...(r.ade === null ? {} : { ade: r.ade }),
  }));
}

/**
 * Current top-level features of one class, or of every class, matching `search` when given
 * (a whole objectid or identifier, or part of a name, case ignored); named ones first, by
 * name, then the others by objectid. A whole objectid or identifier finds a feature below the
 * top level too.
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
  const params: unknown[] = [];
  const param = (value: unknown) => `$${params.push(value)}`;
  const search = query.search === "" ? undefined : query.search;
  const topLevel = "o.is_toplevel = 1";
  const where = [CURRENT, search === undefined ? topLevel : orIdentified(topLevel, search, param)];
  if (query.className !== undefined) {
    where.push(`f.objectclass_id = any(${param(await classIds(db, [query.className]))}::int[])`);
  }
  // A page of `sql` after the condition's parameters.
  const n = params.length;
  const paged = (sql: string, limit: number, offset: number) =>
    db.query<SummaryRow>(`${sql} limit $${n + 1} offset $${n + 2}`, [...params, limit, offset]);
  if (search !== undefined) {
    // Few match: their names are read and sorted.
    where.push(textMatch(search, param));
    const { rows } = await db.query<SummaryRow>(
      `select * from (select ${SUMMARY} from ${FROM} where ${where.join(" and ")}) s
        order by s.name is null, s.name, s.objectid
        limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, query.limit, query.offset],
    );
    return rows.map(toSummary);
  }
  // A whole class may hold millions: named ones come from the name rows (an index), the
  // others by objectid, so that no page reads every name.
  const condition = where.join(" and ");
  const nameRow = (p: string) => `${p}.parent_id is null and ${p}.name = 'name'
     and ${p}.namespace_id = (select id from citydb.namespace where alias = 'core')`;
  const namedFrom = `from citydb.property p join ${FROM} on f.id = p.feature_id
      where ${nameRow("p")} and ${condition}`;
  const { rows: named } = await paged(
    `select f.id::int as id, f.objectid, ${CLASS_NAME} as class_name, p.val_string as name
       ${namedFrom}
        and not exists (select 1 from citydb.property e
                         where e.feature_id = p.feature_id and ${nameRow("e")} and e.id < p.id)
      order by p.val_string, f.objectid`,
    query.limit,
    query.offset,
  );
  if (named.length === query.limit) return named.map(toSummary);
  // Past the named ones: a short page ends them, an empty one leaves them to be counted.
  const counted =
    named.length > 0
      ? query.offset + named.length
      : ((
          await db.query<{ n: number }>(
            `select count(distinct p.feature_id)::int as n ${namedFrom}`,
            params,
          )
        ).rows[0]?.n ?? 0);
  const { rows: unnamed } = await paged(
    `select f.id::int as id, f.objectid, ${CLASS_NAME} as class_name, null as name
       from ${FROM}
      where ${condition}
        and not exists (select 1 from citydb.property p where p.feature_id = f.id and ${nameRow("p")})
      order by f.objectid`,
    query.limit - named.length,
    Math.max(0, query.offset - counted),
  );
  return [...named, ...unnamed].map(toSummary);
}

/**
 * `topLevel`, or `f` is the feature whose whole objectid or identifier `text` is: a part or a
 * surface seldom has a name to be found by, but its identifier names it alone.
 */
export function orIdentified(
  topLevel: string,
  text: string,
  param: (value: unknown) => string,
): string {
  const whole = param(text);
  return `(${topLevel} or f.objectid = ${whole} or f.identifier = ${whole})`;
}

/** A whole objectid or identifier, or part of a name (case ignored), as a condition on `f`. */
export function textMatch(text: string, param: (value: unknown) => string): string {
  const whole = param(text);
  return `f.id in (select id from citydb.feature where objectid = ${whole}
    union all select id from citydb.feature where identifier = ${whole}
    union all ${NAMED(param(containing(text)))})`;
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
    isTopLevel: registry.classes.get(summary.className)?.isTopLevel === true,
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

/** SQL: property row `p` is the qualified `property`, with its namespace id resolved. */
export function named(p: string, property: string, param: (value: unknown) => string): string {
  const [alias, name] = property.split(":");
  return `(${p}.namespace_id = (select id from citydb.namespace where alias = ${param(alias)})
           and ${p}.name = ${param(name)})`;
}

/** A property row's value as text: codes, numbers, URIs and dates (as YYYY-MM-DD). */
export const TEXT = (p: string) =>
  `coalesce(${p}.val_string, ${p}.val_int::text, ${p}.val_double::text, ${p}.val_uri,
            to_char(${p}.val_timestamp, 'YYYY-MM-DD'))`;
/** A property row's value as a number, when it is one. */
export const NUMBER = (p: string) => `coalesce(${p}.val_double, ${p}.val_int::float8)`;

/** `%text%` for ILIKE, with LIKE's own signs (backslash, percent, underscore) taken literally. */
export const containing = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Database ids of classes, by qualified name. */
export async function classIds(db: Queryable, classes: readonly string[]): Promise<number[]> {
  const { rows } = await db.query<{ id: number }>(
    `select o.id from citydb.objectclass o join citydb.namespace n on n.id = o.namespace_id
      where ${CLASS_NAME} = any($1::text[])`,
    [classes],
  );
  return rows.map((r) => r.id);
}

/** Which of `objectids` a current feature has. */
export async function currentAmong(db: Queryable, objectids: readonly string[]): Promise<string[]> {
  const { rows } = await db.query<{ objectid: string }>(
    "select distinct objectid from citydb.feature where objectid = any($1) and termination_date is null",
    [objectids],
  );
  return rows.map((r) => r.objectid);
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

/** A feature as lists show it, from a row read with SUMMARY. */
export function toSummary(row: SummaryRow): FeatureSummary {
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

/** A feature contained in another through `via`, as `partsAround` finds it. */
export interface ContainedRow {
  readonly id: number;
  readonly objectid: string;
  readonly className: string;
  readonly via: string;
}

/**
 * For each objectid and each feature containing one of them through `via` (qualified
 * containing properties, e.g. `bldg:buildingPart`): the current features it contains through
 * `via`. A part's edit is judged with its building and the building's other parts.
 */
export async function partsAround(
  db: Queryable,
  objectids: readonly string[],
  via: readonly string[],
): Promise<Map<string, ContainedRow[]>> {
  if (objectids.length === 0 || via.length === 0) return new Map();
  const { rows } = await db.query<{ owner: string } & ContainedRow>(
    `with edited as (
       select f.id, f.objectid from citydb.feature f where ${CURRENT} and f.objectid = any($1)),
     contains as (
       select p.feature_id as owner_id, p.val_feature_id as part_id, pn.alias || ':' || p.name as via
         from citydb.property p join citydb.namespace pn on pn.id = p.namespace_id
        where p.val_relation_type = 1 and p.parent_id is null and pn.alias || ':' || p.name = any($2)),
     owner as (
       select id, objectid from edited
        union
       select c.id, c.objectid from contains x
         join edited e on e.id = x.part_id
         join citydb.feature c on c.id = x.owner_id and c.termination_date is null)
     select w.objectid as owner, f.id::int as id, f.objectid, ${CLASS_NAME} as "className", x.via
       from owner w
       join contains x on x.owner_id = w.id
       join ${FROM} on f.id = x.part_id
      where ${CURRENT}
      order by w.objectid, f.objectid`,
    [objectids, via],
  );
  const parts = new Map<string, ContainedRow[]>();
  for (const { owner, ...part } of rows) parts.set(owner, [...(parts.get(owner) ?? []), part]);
  return parts;
}
