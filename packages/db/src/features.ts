/**
 * Read-only access to features. Every read of "the model" goes through CURRENT (ADR-0003).
 */
import {
  type AttributeCondition,
  type ClassCount,
  type FeatureDetail,
  type FeatureQuery,
  type FeatureSummary,
  MAX_OBJECTIDS,
} from "@epsq/core";
import { BUILDING_BOUNDARY_PROPERTY, FILLING_PROPERTY, type Shell3 } from "@epsq/geometry";
import { isSubclass, partProperties, type Registry } from "@epsq/schema";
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
 * Ids of the features with a name matching an ILIKE pattern, read from the name rows:
 * matching through DISPLAY_NAME runs a subquery per feature (and wakes PostgreSQL's JIT).
 */
const NAMED = (pattern: string) => `select p.feature_id from citydb.property p
    join citydb.namespace pn on pn.id = p.namespace_id
   where p.parent_id is null and pn.alias = 'core' and p.name = 'name'
     and p.val_string ilike ${pattern}`;

const SUMMARY = `f.id::int as id, f.objectid, ${CLASS_NAME} as class_name, ${DISPLAY_NAME} as name`;

interface SummaryRow {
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
function orIdentified(topLevel: string, text: string, param: (value: unknown) => string): string {
  const whole = param(text);
  return `(${topLevel} or f.objectid = ${whole} or f.identifier = ${whole})`;
}

/** A whole objectid or identifier, or part of a name (case ignored), as a condition on `f`. */
function textMatch(text: string, param: (value: unknown) => string): string {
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
    /** Keep features with a code not in this list (its URL) or in its own code space's. */
    readonly outside?: string;
  };
  /** Most objectids returned; `total` still counts every match. */
  readonly limit: number;
}

/**
 * Objectids of the current features a query selects, in objectid order, and how many match.
 * Without a value, the features that lack the property as completeness counts it: on the
 * feature and on its parts (`incomplete`).
 */
export async function selectFeatures(
  db: Queryable,
  registry: Registry,
  query: SelectionQuery,
): Promise<{ readonly total: number; readonly objectids: string[] }> {
  const where = query.where;
  if (where !== undefined && where.value === undefined) {
    const classes = subclassesOf(registry, query.className);
    const params: unknown[] = [];
    const param = (v: unknown) => `$${params.push(v)}`;
    const matching =
      where.outside === undefined
        ? `from ${FROM} where ${CURRENT} and (${await incomplete(db, registry, classes, where.property, param)})`
        : `from ${FROM} where ${CURRENT} and ${CLASS_NAME} = any(${param(classes)})
             and f.id in ${outsideList(where.property, where.outside, param)}`;
    const [page, count] = await Promise.all([
      db.query<{ objectid: string }>(
        `select f.objectid ${matching} order by f.objectid limit ${query.limit}`,
        params,
      ),
      db.query<{ total: number }>(
        `select count(*)::int as total from (select 1 ${matching} limit ${MAX_OBJECTIDS}) m`,
        params,
      ),
    ]);
    return { total: count.rows[0]?.total ?? 0, objectids: page.rows.map((r) => r.objectid) };
  }
  const found = await findFeatures(
    db,
    registry,
    {
      className: query.className,
      ...(where?.value === undefined
        ? {}
        : { where: [{ property: where.property, op: "=", value: where.value }] }),
    },
    { limit: query.limit, offset: 0, names: false },
  );
  return { total: found.total, objectids: found.features.map((f) => f.objectid) };
}

const subclassesOf = (registry: Registry, className: string) =>
  [...registry.classes.keys()].filter((c) => isSubclass(registry, c, className));

/**
 * SQL: feature `f`, of one of `classes`, lacks `property` and its parts do not make up for
 * it: it has none through the class's part properties (`partProperties`), or one of them
 * lacks it too. The same judgement as validation's `completeness.required-property`.
 * Set-based, with class and namespace ids resolved, so the plan stays cheap: per-feature
 * subqueries cost enough to switch on JIT, which took longer than the query itself.
 */
async function incomplete(
  db: Queryable,
  registry: Registry,
  classes: readonly string[],
  property: string,
  param: (value: unknown) => string,
): Promise<string> {
  const having = havingProperty(property, param);
  const byVia = Map.groupBy(classes, (c) => partProperties(registry, c, property).join(" "));
  const groups = await Promise.all(
    [...byVia].map(async ([via, members]) => {
      const inClass = `f.objectclass_id = any(${param(await classIds(db, members))}::int[])`;
      if (via === "") return `(${inClass} and f.id not in ${having})`;
      const parts = (also: string) => `(select x.feature_id from citydb.property x
            join citydb.feature k on k.id = x.val_feature_id and k.termination_date is null
           where x.parent_id is null and x.val_relation_type = 1
             and (${through(via, param)})${also})`;
      return `(${inClass} and f.id not in ${having}
               and (f.id not in ${parts("")} or f.id in ${parts(` and k.id not in ${having}`)}))`;
    }),
  );
  return groups.join(" or ");
}

/**
 * SQL: feature `f` is a part that `property` is asked of through its container: contained
 * through one of the containers' part properties in a current feature of one of `classes`
 * that lacks it. Empty when no class has parts for it.
 */
async function askedOfParts(
  db: Queryable,
  registry: Registry,
  classes: readonly string[],
  property: string,
  param: (value: unknown) => string,
): Promise<string> {
  const having = havingProperty(property, param);
  const byVia = Map.groupBy(classes, (c) => partProperties(registry, c, property).join(" "));
  byVia.delete("");
  const groups = await Promise.all(
    [...byVia].map(
      async ([via, members]) => `f.id in (select x.val_feature_id from citydb.property x
          join citydb.feature w on w.id = x.feature_id and w.termination_date is null
         where x.parent_id is null and x.val_relation_type = 1 and (${through(via, param)})
           and w.objectclass_id = any(${param(await classIds(db, members))}::int[])
           and w.id not in ${having})`,
    ),
  );
  return groups.join(" or ");
}

/** SQL: property row `p` is the qualified `property`, with its namespace id resolved. */
function named(p: string, property: string, param: (value: unknown) => string): string {
  const [alias, name] = property.split(":");
  return `(${p}.namespace_id = (select id from citydb.namespace where alias = ${param(alias)})
           and ${p}.name = ${param(name)})`;
}

/** SQL: the ids of the features that have `property` at the top level. */
const havingProperty = (property: string, param: (value: unknown) => string) =>
  `(select p.feature_id from citydb.property p
     where p.parent_id is null and ${named("p", property, param)})`;

/** SQL: property row `x` is one of the space-separated part properties `via`. */
const through = (via: string, param: (value: unknown) => string) =>
  via
    .split(" ")
    .map((v) => named("x", v, param))
    .join(" or ");

/**
 * SQL: ids of the features with a top-level code of `property` that is not in the list it is
 * checked against: its code space when that is a registered list, else `list`, the one the
 * profile binds. The same judgement as validation's `semantic.codelist-value`; a code space
 * no list is registered under is not judged.
 */
const outsideList = (property: string, list: string, param: (value: unknown) => string) =>
  `(select p.feature_id from citydb.property p
      cross join lateral (select coalesce(p.val_codespace, ${param(list)}) as url) l
     where p.parent_id is null and ${named("p", property, param)} and p.val_string is not null
       and exists (select from citydb.codelist c where c.url = l.url)
       and not exists (select from citydb.codelist c
                         join citydb.codelist_entry e on e.codelist_id = c.id
                        where c.url = l.url and e.code = p.val_string))`;

/** A property row's value as text: codes, numbers, URIs and dates (as YYYY-MM-DD). */
const TEXT = (p: string) =>
  `coalesce(${p}.val_string, ${p}.val_int::text, ${p}.val_double::text, ${p}.val_uri,
            to_char(${p}.val_timestamp, 'YYYY-MM-DD'))`;
const NUMBER = (p: string) => `coalesce(${p}.val_double, ${p}.val_int::float8)`;

/** `%text%` for ILIKE, with LIKE's own signs (backslash, percent, underscore) taken literally. */
const containing = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Current features matching every criterion of `query` (roadmap R1): a page of them in
 * objectid order, named unless `names` is false, and how many match, up to MAX_OBJECTIDS
 * (`more` when there are more: counting them all reads them all). Text matches an objectid or identifier whole, or part of a name:
 * part of an identifier would need an index 3DCityDB does not have. Without a class, a whole
 * objectid or identifier also finds a feature below the top level.
 */
export async function findFeatures(
  db: Queryable,
  registry: Registry,
  query: FeatureQuery,
  page: { readonly limit: number; readonly offset: number; readonly names?: boolean },
): Promise<{ readonly total: number; readonly more?: true; readonly features: FeatureSummary[] }> {
  const params: unknown[] = [];
  const param = (value: unknown) => `$${params.push(value)}`;
  const where = [CURRENT];

  // Class ids rather than names, so PostgreSQL can estimate how many features match.
  const className = query.className;
  const classes = [...registry.classes.values()]
    .filter((c) =>
      className === undefined ? c.isTopLevel : isSubclass(registry, c.name, className),
    )
    .map((c) => c.name);
  const ofClass = `f.objectclass_id = any(${param(await classIds(db, classes))}::int[])`;
  where.push(
    className === undefined && query.text !== undefined
      ? orIdentified(ofClass, query.text, param)
      : ofClass,
  );
  if (query.text !== undefined) {
    where.push(textMatch(query.text, param));
  }
  for (const condition of query.where ?? []) where.push(conditionSql(condition, param));
  for (const m of query.measures ?? []) {
    where.push(`${VOLUME_SQL} ${m.op} ${param(m.value)}::double precision`);
  }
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

  const matching = `from ${FROM} where ${where.join(" and ")}`;
  const n = params.length;
  // Names are read for the page only: a subquery per row would be one per match otherwise.
  const [{ rows }, { rows: counted }] = await Promise.all([
    db.query<SummaryRow>(
      `select f.id, f.objectid, f.class_name,
              ${page.names === false ? "null" : DISPLAY_NAME} as name
         from (select f.id::int as id, f.objectid, ${CLASS_NAME} as class_name ${matching}
                order by f.objectid limit $${n + 1} offset $${n + 2}) f
        order by f.objectid`,
      [...params, page.limit, page.offset],
    ),
    db.query<{ total: number }>(
      `select count(*)::int as total from (select 1 ${matching} limit ${MAX_OBJECTIDS + 1}) m`,
      params,
    ),
  ]);
  const total = counted[0]?.total ?? 0;
  return {
    total: Math.min(total, MAX_OBJECTIDS),
    ...(total > MAX_OBJECTIDS ? { more: true as const } : {}),
    features: rows.map(toSummary),
  };
}

/** Database ids of classes, by qualified name. */
async function classIds(db: Queryable, classes: readonly string[]): Promise<number[]> {
  const { rows } = await db.query<{ id: number }>(
    `select o.id from citydb.objectclass o join citydb.namespace n on n.id = o.namespace_id
      where ${CLASS_NAME} = any($1::text[])`,
    [classes],
  );
  return rows.map((r) => r.id);
}

/**
 * The volume (m³) the solids of the feature `f` and of the features it contains enclose, the
 * highest LoD of each; null without a solid. PostGIS without SFCGAL has no ST_Volume: each
 * face's fan of triangles adds its signed volume against a corner of the solid's box (the
 * divergence theorem), which holds for any planar face, holes included. Faces are oriented
 * outwards in CityGML (OGC 20-010 §10.1.4 Solid); the sum's sign is dropped anyway.
 */
const VOLUME_SQL = `(
  with recursive tree (id) as (
    select f.id
    union all
    select p.val_feature_id from citydb.property p join tree t on p.feature_id = t.id
     where p.val_relation_type = 1),
  solids as (
    select distinct on (p.feature_id) g.geometry as geom
      from tree t
      join citydb.property p on p.feature_id = t.id and p.val_geometry_id is not null
      join citydb.geometry_data g on g.id = p.val_geometry_id
     where (g.geometry_properties->>'type')::int = 9
     order by p.feature_id, p.val_lod desc)
  select sum((select abs(sum(ax * (by_ * cz - bz * cy) + ay * (bz * cx - bx * cz)
                             + az * (bx * cy - by_ * cx))) / 6
                from (select first_value(x) over w as ax, first_value(y) over w as ay,
                             first_value(z) over w as az, x as bx, y as by_, z as bz,
                             lead(x) over w as cx, lead(y) over w as cy, lead(z) over w as cz
                        from (select (d.path)[1] as face, (d.path)[2] as ring, (d.path)[3] as k,
                                     st_x(d.geom) - st_xmin(s.geom) as x,
                                     st_y(d.geom) - st_ymin(s.geom) as y,
                                     st_z(d.geom) - st_zmin(s.geom) as z
                                from st_dumppoints(s.geom) d) v
                      window w as (partition by face, ring order by k)) t
               where cx is not null))
    from solids s)`;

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
        : c.op === "="
          ? `and ${equalSql(v, c.value ?? "", param)}`
          : c.op === "!="
            ? `and ${TEXT(v)} <> ${param(c.value)}`
            : `and ${compareSql(v, c.op, Number(c.value), param)}`;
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

/**
 * A value equal to `value` as TEXT() reads it, on the value columns themselves so that
 * 3DCityDB's indexes on them apply (TEXT() is an expression no index covers).
 */
function equalSql(v: string, value: string, param: (value: unknown) => string): string {
  const text = param(value);
  const alternatives = [`${v}.val_string = ${text}`, `${v}.val_uri = ${text}`];
  const number = Number(value);
  if (value.trim() !== "" && Number.isFinite(number)) {
    alternatives.push(`${v}.val_double = ${param(number)}::float8`);
    if (Number.isSafeInteger(number)) alternatives.push(`${v}.val_int = ${param(number)}::bigint`);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const day = param(value);
    alternatives.push(
      `(${v}.val_timestamp >= ${day}::date and ${v}.val_timestamp < ${day}::date + 1)`,
    );
  }
  return `(${alternatives.join(" or ")})`;
}

/**
 * A number compared with `op` as NUMBER() reads it, on the value columns so that their
 * indexes apply; the integer column with the integer bound that means the same.
 */
function compareSql(
  v: string,
  op: "<" | "<=" | ">" | ">=",
  number: number,
  param: (value: unknown) => string,
): string {
  const bound = op === "<" || op === ">=" ? Math.ceil(number) : Math.floor(number);
  return `(${v}.val_double ${op} ${param(number)}::float8 or ${v}.val_int ${op} ${param(bound)}::bigint)`;
}

/** Distinct values listed for an attribute that has no more than this many. */
const LISTED_VALUES = 20;

/**
 * Attributes the current features of a class (with its subclasses; every top-level class
 * without one) have values for, as a find condition names them: top-level properties with a
 * value, and parts of the others (`con:height/con:value`). Generic attributes included, since
 * they are read from the data, not the registry. Values are listed when there are few.
 * Past SAMPLED features only the first SAMPLED (by id) are read, and `sample` says so: reading
 * every value of a million features takes seconds.
 */
export async function attributesOf(
  db: Queryable,
  registry: Registry,
  className: string | undefined,
): Promise<{ readonly attributes: AttributeInUse[]; readonly sample?: number }> {
  const classes = [...registry.classes.values()]
    .filter((c) =>
      className === undefined ? c.isTopLevel : isSubclass(registry, c.name, className),
    )
    .map((c) => c.name);
  const { rows: read } = await db.query<{ id: string }>(
    `select f.id from citydb.feature f
      where ${CURRENT} and f.objectclass_id = any($1::int[])
      order by f.id limit ${SAMPLED + 1}`,
    [await classIds(db, classes)],
  );
  const sampled = read.length > SAMPLED;
  const ids = read.slice(0, SAMPLED).map((r) => r.id);
  // The value that counts is the property's own (p), or its part's (q).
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
       from (select p.feature_id,
                    pn.alias || ':' || p.name || coalesce('/' || qn.alias || ':' || q.name, '')
                      as property,
                    case when q.id is null then ${TEXT("p")} else ${TEXT("q")} end as text,
                    case when q.id is null then ${NUMBER("p")} else ${NUMBER("q")} end as number
               from citydb.property p
               join citydb.namespace pn on pn.id = p.namespace_id
               left join citydb.property q on q.parent_id = p.id
               left join citydb.namespace qn on qn.id = q.namespace_id
              where p.feature_id = any($1::bigint[]) and p.parent_id is null) a
      where a.text is not null
      group by a.property order by a.property`,
    [ids],
  );
  const attributes = rows.map((r) => ({
    property: r.property,
    features: r.features,
    numeric: r.numeric,
    ...(r.values === null ? {} : { values: r.values }),
  }));
  return sampled ? { attributes, sample: SAMPLED } : { attributes };
}

/** Features `attributesOf` reads at most. */
const SAMPLED = 10_000;

/** An attribute with values in the data, as `attributesOf` finds it. */
export interface AttributeInUse {
  /** As a find condition names it: `bldg:function`, `con:height/con:value`. */
  readonly property: string;
  /** How many of the features read have a value for it. */
  readonly features: number;
  /** Every value is a number, so `<`…`>=` apply. */
  readonly numeric: boolean;
  /** Its distinct values among the features read, when there are few. */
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

/** How many current features of a class have a property the profile requires. */
export interface RequirementCount {
  readonly className: string;
  readonly property: string;
  readonly features: number;
  readonly missing: number;
}

/**
 * For each required property, per concrete class that must have it: how many current
 * features there are and how many lack the property, on the feature and on its parts
 * (`incomplete`). Given `objectids`, only those features are counted (a selection), and
 * among them also the parts the property is asked of through their container, per class
 * of part (`askedOfParts`): a selection of a building's parts that lack it.
 */
export async function countMissing(
  db: Queryable,
  registry: Registry,
  required: readonly { readonly class: string; readonly properties: readonly string[] }[],
  objectids?: readonly string[],
): Promise<RequirementCount[]> {
  const counts: RequirementCount[] = [];
  for (const requirement of required) {
    const classes = subclassesOf(registry, requirement.class);
    for (const property of requirement.properties) {
      const params: unknown[] = [classes, objectids ?? null];
      const lacking = await incomplete(
        db,
        registry,
        classes,
        property,
        (v) => `$${params.push(v)}`,
      );
      const { rows } = await db.query<{ class_name: string; features: number; missing: number }>(
        `select ${CLASS_NAME} as class_name, count(*)::int as features,
                count(*) filter (where ${lacking})::int as missing
           from ${FROM}
          where ${CURRENT} and ${CLASS_NAME} = any($1)
            and ($2::text[] is null or f.objectid = any($2))
          group by 1 order by 1`,
        params,
      );
      counts.push(
        ...rows.map((r) => ({
          className: r.class_name,
          property,
          features: r.features,
          missing: r.missing,
        })),
      );
      if (objectids === undefined) continue;
      const partParams: unknown[] = [classes, objectids];
      const param = (v: unknown) => `$${partParams.push(v)}`;
      const asked = await askedOfParts(db, registry, classes, property, param);
      if (asked === "") continue;
      // Parts of a class the requirement names are counted above, as features of their own.
      const parts = await db.query<{ class_name: string; features: number; missing: number }>(
        `select ${CLASS_NAME} as class_name, count(*)::int as features,
                count(*) filter (where f.id not in ${havingProperty(property, param)})::int as missing
           from ${FROM}
          where ${CURRENT} and not ${CLASS_NAME} = any($1) and f.objectid = any($2) and (${asked})
          group by 1 order by 1`,
        partParams,
      );
      counts.push(
        ...parts.rows.map((r) => ({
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

/** How many current features of a class have a property bound to a code list, and with a code outside it. */
export interface CodeListCount {
  readonly className: string;
  readonly property: string;
  /** The list the profile binds to the property, by URL. */
  readonly list: string;
  readonly features: number;
  readonly outside: number;
}

/**
 * For each property the profile binds to a code list, per class of the features that have
 * it: how many there are and how many hold a code outside its list (`outsideList`). Codes as
 * stored, before any change set: what a change to the value would be told.
 */
export async function countOutsideLists(
  db: Queryable,
  codeLists: Readonly<Record<string, string>>,
): Promise<CodeListCount[]> {
  const counts: CodeListCount[] = [];
  for (const [property, list] of Object.entries(codeLists)) {
    const params: unknown[] = [];
    const param = (v: unknown) => `$${params.push(v)}`;
    const { rows } = await db.query<{ class_name: string; features: number; outside: number }>(
      `select ${CLASS_NAME} as class_name, count(*)::int as features,
              count(*) filter (where f.id in ${outsideList(property, list, param)})::int as outside
         from ${FROM}
        where ${CURRENT} and f.id in ${havingProperty(property, param)}
        group by 1 order by 1`,
      params,
    );
    counts.push(
      ...rows.map((r) => ({
        className: r.class_name,
        property,
        list,
        features: r.features,
        outside: r.outside,
      })),
    );
  }
  return counts;
}

/** A surface contained in a feature, as the roof tool reads it (`@epsq/geometry` ExistingSurface). */
export interface ContainedSurface {
  readonly objectid: string;
  readonly className: string;
  readonly rings: [number, number, number][][];
  /** It also has an LoD 3 geometry or openings (ADR-0024). */
  readonly lod3?: true;
}

/**
 * The surfaces a current feature contains, each with the exterior rings of its polygons below
 * LoD 3 in the database CRS; solids (a part's own shell) are not surfaces. Undefined when the
 * feature is not current.
 */
export async function containedSurfaces(
  db: Queryable,
  id: number,
): Promise<ContainedSurface[] | undefined> {
  if (!(await isCurrent(db, id))) return undefined;
  const { rows } = await db.query<ContainedSurface & { lod3: boolean }>(
    `select f.objectid, ${CLASS_NAME} as "className",
            coalesce((select json_agg(
                (select json_agg(json_build_array(st_x(d.geom), st_y(d.geom), st_z(d.geom)) order by d.path)
                   from st_dumppoints(st_exteriorring(pp.geom)) d)
                order by g.id, pp.path)
               from citydb.geometry_data g
               join citydb.property gp on gp.val_geometry_id = g.id
                    and gp.val_lod is distinct from '3', st_dump(g.geometry) pp
              where g.feature_id = f.id
                and st_geometrytype(g.geometry) in ('ST_MultiPolygon', 'ST_Polygon')), '[]') as rings,
            exists (select 1 from citydb.property l join citydb.namespace ln on ln.id = l.namespace_id
                     where l.feature_id = f.id
                       and (l.val_lod = '3' or ln.alias || ':' || l.name = $2)) as lod3
       from citydb.property p
       join ${FROM} on f.id = p.val_feature_id
      where p.feature_id = $1 and p.val_relation_type = 1 and ${CURRENT}
      order by p.id`,
    [id, FILLING_PROPERTY],
  );
  return rows
    .filter((r) => r.rings.length > 0)
    .map(({ lod3, ...r }) => (lod3 ? { ...r, lod3: true as const } : r));
}

async function isCurrent(db: Queryable, id: number): Promise<boolean> {
  const { rows } = await db.query(`select 1 from citydb.feature f where f.id = $1 and ${CURRENT}`, [
    id,
  ]);
  return rows.length > 0;
}

type Rings = [number, number, number][][];

/**
 * A current feature's boundary surfaces as the opening tool reads them (`@epsq/geometry`
 * Shell3): every polygon, holes included, by LoD, and the openings each surface holds.
 * Undefined when the feature is not current.
 */
export async function featureShell(db: Queryable, id: number): Promise<Shell3 | undefined> {
  if (!(await isCurrent(db, id))) return undefined;
  const polygons = (lod: string) => `coalesce((select json_agg(
              st_asgeojson(pp.geom)::json -> 'coordinates' order by g.id, pp.path)
             from citydb.property gp
             join citydb.geometry_data g on g.id = gp.val_geometry_id, st_dump(g.geometry) pp
            where gp.feature_id = f.id and gp.val_lod = '${lod}'
              and st_geometrytype(g.geometry) = 'ST_MultiPolygon'), '[]')`;
  const { rows } = await db.query<{
    objectid: string;
    className: string;
    lod2: Rings[];
    lod3: Rings[];
    fillings: { objectid: string; className: string; polygons: Rings[] }[];
  }>(
    `select f.objectid, ${CLASS_NAME} as "className", ${polygons("2")} as lod2,
            ${polygons("3")} as lod3,
            coalesce((select json_agg(json_build_object('objectid', w.objectid,
                       'className', w."className", 'polygons', w.polygons) order by w.id)
               from (select fp.id, f.objectid, ${CLASS_NAME} as "className", ${polygons("3")} as polygons
                       from citydb.property fp
                       join ${FROM} on f.id = fp.val_feature_id
                       join citydb.namespace fn on fn.id = fp.namespace_id
                      where fp.feature_id = s.id and fn.alias || ':' || fp.name = $3
                        and ${CURRENT}) w),
              '[]') as fillings
       from citydb.property p
       join citydb.namespace pn on pn.id = p.namespace_id
       join ${FROM} on f.id = p.val_feature_id
       cross join lateral (select f.id) s
      where p.feature_id = $1 and pn.alias || ':' || p.name = $2 and p.val_relation_type = 1
        and ${CURRENT}
      order by p.id`,
    [id, BUILDING_BOUNDARY_PROPERTY, FILLING_PROPERTY],
  );
  const { rows: solid } = await db.query(
    `select 1 from citydb.property p join citydb.geometry_data g on g.id = p.val_geometry_id
      where p.feature_id = $1 and p.val_lod = '2' and st_geometrytype(g.geometry) = 'ST_PolyhedralSurface'`,
    [id],
  );
  const polygon = ([exterior = [], ...interiors]: Rings) => ({
    exterior,
    ...(interiors.length === 0 ? {} : { interiors }),
  });
  return {
    solid: solid.length > 0,
    surfaces: rows.map((r) => ({
      objectid: r.objectid,
      className: r.className,
      lod2: r.lod2.map(polygon),
      lod3: r.lod3.map(polygon),
      fillings: r.fillings.map((w) => ({ ...w, polygons: w.polygons.map(polygon) })),
    })),
  };
}
