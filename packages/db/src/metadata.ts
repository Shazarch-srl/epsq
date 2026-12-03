import {
  type AdeRow,
  type CityDbMetadata,
  type DataTypeRow,
  fromCityDbMetadata,
  type NamespaceRow,
  type ObjectClassRow,
  type Registry,
} from "@groma/schema";
import type { Queryable } from "./queryable.ts";

/** Read the 3DCityDB v5 metadata tables, ordered by id for stable fixtures. */
export async function readMetadata(db: Queryable): Promise<CityDbMetadata> {
  const [namespaces, ades, objectClasses, dataTypes] = await Promise.all([
    db.query<NamespaceRow>("select id, alias, namespace from citydb.namespace order by id"),
    db.query<AdeRow>("select id, name from citydb.ade order by id"),
    db.query<ObjectClassRow>(
      `select id, superclass_id, classname, is_abstract, is_toplevel, ade_id, namespace_id, schema
         from citydb.objectclass order by id`,
    ),
    db.query<DataTypeRow>(
      `select id, supertype_id, typename, is_abstract, ade_id, namespace_id, schema
         from citydb.datatype order by id`,
    ),
  ]);
  return {
    namespaces: namespaces.rows,
    ades: ades.rows,
    objectClasses: objectClasses.rows,
    dataTypes: dataTypes.rows,
  };
}

/** Build the registry of the connected database, or fail loudly: editing without it is unsafe. */
export async function loadRegistry(db: Queryable): Promise<Registry> {
  const build = fromCityDbMetadata(await readMetadata(db));
  if (!build.ok) {
    throw new Error(`3DCityDB metadata is inconsistent:\n- ${build.problems.join("\n- ")}`);
  }
  return build.registry;
}
