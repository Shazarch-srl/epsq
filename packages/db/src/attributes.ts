/**
 * The attributes current features have values for, as find conditions name them.
 */
import { isSubclass, type Registry } from "@epsq/schema";
import { CURRENT, classIds, NUMBER, TEXT } from "./features.ts";
import type { Queryable } from "./queryable.ts";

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
