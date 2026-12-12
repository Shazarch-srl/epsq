/**
 * What the profile asks of the current features, in SQL (ADR-0013): which miss a required
 * property or hold a code outside its list, and how many.
 */
import { isSubclass, partProperties, type Registry } from "@epsq/schema";
import { CLASS_NAME, CURRENT, classIds, FROM, named } from "./features.ts";
import type { Queryable } from "./queryable.ts";

/** A class and every registered class below it. */
export const subclassesOf = (registry: Registry, className: string) =>
  [...registry.classes.keys()].filter((c) => isSubclass(registry, c, className));

/**
 * SQL: feature `f`, of one of `classes`, lacks `property` and its parts do not make up for
 * it: it has none through the class's part properties (`partProperties`), or one of them
 * lacks it too. The same judgement as validation's `completeness.required-property`.
 * Set-based, with class and namespace ids resolved, so the plan stays cheap: per-feature
 * subqueries cost enough to switch on JIT, which took longer than the query itself.
 */
export async function incomplete(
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
export const outsideList = (property: string, list: string, param: (value: unknown) => string) =>
  `(select p.feature_id from citydb.property p
      cross join lateral (select coalesce(p.val_codespace, ${param(list)}) as url) l
     where p.parent_id is null and ${named("p", property, param)} and p.val_string is not null
       and exists (select from citydb.codelist c where c.url = l.url)
       and not exists (select from citydb.codelist c
                         join citydb.codelist_entry e on e.codelist_id = c.id
                        where c.url = l.url and e.code = p.val_string))`;

/** How many current features of a class have a property the profile requires. */
export interface RequirementCount {
  readonly className: string;
  readonly property: string;
  readonly features: number;
  readonly missing: number;
  /** The features that lack it; only when a selection was counted. */
  readonly objectids?: readonly string[];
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
      const { rows } = await db.query<{
        class_name: string;
        features: number;
        missing: number;
        objectids: string[] | null;
      }>(
        `select ${CLASS_NAME} as class_name, count(*)::int as features,
                count(*) filter (where ${lacking})::int as missing,
                array_agg(f.objectid) filter (where $2::text[] is not null and (${lacking})) as objectids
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
          ...(objectids === undefined ? {} : { objectids: r.objectids ?? [] }),
        })),
      );
      if (objectids === undefined) continue;
      const partParams: unknown[] = [classes, objectids];
      const param = (v: unknown) => `$${partParams.push(v)}`;
      const asked = await askedOfParts(db, registry, classes, property, param);
      if (asked === "") continue;
      // Parts of a class the requirement names are counted above, as features of their own.
      const parts = await db.query<{
        class_name: string;
        features: number;
        missing: number;
        objectids: string[] | null;
      }>(
        `select ${CLASS_NAME} as class_name, count(*)::int as features,
                count(*) filter (where f.id not in ${havingProperty(property, param)})::int as missing,
                array_agg(f.objectid) filter (where f.id not in ${havingProperty(property, param)}) as objectids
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
          objectids: r.objectids ?? [],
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
