/**
 * Finding and selecting current features: by class, text, attribute conditions, area and
 * what the profile asks of them (roadmap R1).
 */
/**
 * Read-only access to features. Every read of "the model" goes through CURRENT (ADR-0003).
 */
import {
  type AttributeCondition,
  type FeatureQuery,
  type FeatureSummary,
  MAX_OBJECTIDS,
} from "@epsq/core";
import { isSubclass, type Registry } from "@epsq/schema";
import {
  CLASS_NAME,
  CURRENT,
  classIds,
  containing,
  DISPLAY_NAME,
  FROM,
  orIdentified,
  type SummaryRow,
  TEXT,
  textMatch,
  toSummary,
} from "./features.ts";
import type { Queryable } from "./queryable.ts";
import { incomplete, outsideList, subclassesOf } from "./requirements.ts";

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
  const matching = await matchingSql(db, registry, query, param);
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

/**
 * SQL `from … where …` of the current features matching every criterion of `query`, as
 * `f` with its class (`n`, `o`); values are passed through `param`.
 */
export async function matchingSql(
  db: Queryable,
  registry: Registry,
  query: FeatureQuery,
  param: (value: unknown) => string,
): Promise<string> {
  const where = [CURRENT];

  // Class ids rather than names, so PostgreSQL can estimate how many features match.
  const className = query.className;
  const classes = [...registry.classes.values()]
    .filter((c) =>
      className === undefined ? c.isTopLevel : isSubclass(registry, c.name, className),
    )
    .map((c) => c.name);
  // Passed only where used: PostgreSQL refuses a parameter the statement never reads.
  const ofClass = async () =>
    `f.objectclass_id = any(${param(await classIds(db, classes))}::int[])`;
  if (query.objectids !== undefined) {
    // Named features may be parts: without a class, the objectids alone say which.
    where.push(`f.objectid = any(${param(query.objectids)}::text[])`);
    if (className !== undefined) where.push(await ofClass());
  } else {
    const of = await ofClass();
    where.push(
      className === undefined && query.text !== undefined
        ? orIdentified(of, query.text, param)
        : of,
    );
  }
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

  return `from ${FROM} where ${where.join(" and ")}`;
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
  const { rows, v } = propertyRows(c.property, "f.id", param);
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
  const has = `select 1 ${rows} ${value}`;
  return c.op === "missing" ? `not exists (${has})` : `exists (${has})`;
}

/**
 * SQL `from … where …` of the rows of a property path (a top-level property, or one of its
 * parts after `/`) of the feature whose id is `feature`; `v` names the row holding the value.
 */
export function propertyRows(
  path: string,
  feature: string,
  param: (value: unknown) => string,
): { readonly rows: string; readonly v: "p" | "q" } {
  const [top = "", part] = path.split("/");
  const named = (alias: string, qualified: string) => {
    const [ns, name] = qualified.split(":");
    return `${alias}n.alias = ${param(ns)} and ${alias}.name = ${param(name)}`;
  };
  const partJoin =
    part === undefined
      ? ""
      : `join citydb.property q on q.parent_id = p.id
         join citydb.namespace qn on qn.id = q.namespace_id and ${named("q", part)}`;
  return {
    rows: `from citydb.property p
       join citydb.namespace pn on pn.id = p.namespace_id ${partJoin}
      where p.feature_id = ${feature} and p.parent_id is null and ${named("p", top)}`,
    // The value compared is the property's own (p), or that of its part (q).
    v: part === undefined ? "p" : "q",
  };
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
