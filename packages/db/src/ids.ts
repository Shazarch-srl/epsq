import type { Queryable } from "./queryable.ts";

/** NAMESPACE, DATATYPE and OBJECTCLASS ids by alias and qualified name, as rows reference them. */
export interface Ids {
  readonly namespaces: ReadonlyMap<string, number>;
  readonly datatypes: ReadonlyMap<string, number>;
  readonly classes: ReadonlyMap<string, number>;
}

/** Read the ids written rows need; the registry is built from the same tables. */
export async function idsByName(tx: Queryable): Promise<Ids> {
  const [namespaces, datatypes, classes] = await Promise.all([
    tx.query<{ alias: string; id: number }>("select alias, id from citydb.namespace"),
    tx.query<{ name: string; id: number }>(
      `select n.alias || ':' || d.typename as name, d.id
         from citydb.datatype d join citydb.namespace n on n.id = d.namespace_id`,
    ),
    tx.query<{ name: string; id: number }>(
      `select n.alias || ':' || o.classname as name, o.id
         from citydb.objectclass o join citydb.namespace n on n.id = o.namespace_id`,
    ),
  ]);
  return {
    namespaces: new Map(namespaces.rows.map((r) => [r.alias, r.id])),
    datatypes: new Map(datatypes.rows.map((r) => [r.name, r.id])),
    classes: new Map(classes.rows.map((r) => [r.name, r.id])),
  };
}
