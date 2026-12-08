/** Test helpers only (exported as `@epsq/db/test-support`); production code never imports it. */
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { Queryable } from "./queryable.ts";

/**
 * A PGlite database with every migration applied in name order, as migrate.sh does, but those
 * that say they need PostGIS: PGlite has none, and `*.db.test.ts` test them on the database.
 */
export async function migrated(): Promise<PGlite> {
  const db = new PGlite();
  const dir = new URL("../migrations/", import.meta.url);
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = await readFile(new URL(name, dir), "utf8");
    if (/^-- Needs PostGIS/m.test(sql)) continue;
    await db.exec(sql);
  }
  return db;
}

/**
 * Inserts `epsq-test-building` (function 9998, a nested height, an appearance) containing
 * `epsq-test-roof` (a textured geometry). Use inside a transaction that is rolled back.
 */
export async function seedBuilding(tx: Queryable): Promise<void> {
  await tx.query(`
    create temp table seed_ids on commit drop as select
      nextval('citydb.feature_seq') as building, nextval('citydb.feature_seq') as roof,
      nextval('citydb.geometry_data_seq') as geometry, nextval('citydb.appearance_seq') as appearance,
      nextval('citydb.surface_data_seq') as surface_data;
    create function pg_temp.ns(a text) returns int language sql as
      'select id from citydb.namespace where alias = a';
    create function pg_temp.dt(a text, t text) returns int language sql as
      'select d.id from citydb.datatype d join citydb.namespace n on n.id = d.namespace_id
        where n.alias = a and d.typename = t';
    create function pg_temp.oc(a text, c text) returns int language sql as
      'select o.id from citydb.objectclass o join citydb.namespace n on n.id = o.namespace_id
        where n.alias = a and o.classname = c';

    insert into citydb.feature (id, objectclass_id, objectid, reason_for_update, creation_date)
      select building, pg_temp.oc('bldg', 'Building'), 'epsq-test-building', 'seeded', timestamptz '2026-01-01T00:00:00Z' from seed_ids
      union all
      select roof, pg_temp.oc('con', 'RoofSurface'), 'epsq-test-roof', 'seeded', timestamptz '2026-01-01T00:00:00Z' from seed_ids;
    insert into citydb.geometry_data (id, geometry, geometry_properties, feature_id)
      select geometry, st_geomfromtext('POLYGON Z ((0 0 10, 10 0 10, 10 10 12, 0 0 10))',
             (select srid from citydb.database_srs)), '{"type": 5}', roof from seed_ids;
    insert into citydb.appearance (id, objectid, theme, is_global, feature_id)
      select appearance, 'epsq-test-appearance', 'rgbTexture', 0, building from seed_ids;
    insert into citydb.surface_data (id, objectid, objectclass_id)
      select surface_data, 'epsq-test-texture', pg_temp.oc('app', 'ParameterizedTexture') from seed_ids;
    insert into citydb.appear_to_surface_data (id, appearance_id, surface_data_id)
      select nextval('citydb.appear_to_surface_data_seq'), appearance, surface_data from seed_ids;
    insert into citydb.surface_data_mapping (surface_data_id, geometry_data_id, texture_mapping)
      select surface_data, geometry, '{"ring": [[0, 0], [1, 0], [1, 1], [0, 0]]}' from seed_ids;

    insert into citydb.property (id, feature_id, namespace_id, datatype_id, name, val_string)
      select nextval('citydb.property_seq'), building, pg_temp.ns('bldg'), pg_temp.dt('core', 'Code'),
             'function', '9998' from seed_ids;
    insert into citydb.property (id, feature_id, namespace_id, datatype_id, name, val_feature_id, val_relation_type)
      select nextval('citydb.property_seq'), building, pg_temp.ns('core'),
             pg_temp.dt('core', 'FeatureProperty'), 'boundary', roof, 1 from seed_ids;
    insert into citydb.property (id, feature_id, namespace_id, datatype_id, name, val_appearance_id)
      select nextval('citydb.property_seq'), building, pg_temp.ns('core'),
             pg_temp.dt('core', 'AppearanceProperty'), 'appearance', appearance from seed_ids;
    insert into citydb.property (id, feature_id, namespace_id, datatype_id, name, val_geometry_id, val_lod)
      select nextval('citydb.property_seq'), roof, pg_temp.ns('core'),
             pg_temp.dt('core', 'GeometryProperty'), 'lod2MultiSurface', geometry, '2' from seed_ids;

    create temp table seed_height on commit drop as
      select nextval('citydb.property_seq') as id, building from seed_ids;
    insert into citydb.property (id, feature_id, namespace_id, datatype_id, name)
      select id, building, pg_temp.ns('con'), pg_temp.dt('con', 'Height'), 'height' from seed_height;
    insert into citydb.property (id, feature_id, parent_id, namespace_id, datatype_id, name, val_double, val_uom)
      select nextval('citydb.property_seq'), building, id, pg_temp.ns('con'), pg_temp.dt('core', 'Measure'),
             'value', 8.55, 'm' from seed_height;
    insert into citydb.property (id, feature_id, parent_id, namespace_id, datatype_id, name, val_string)
      select nextval('citydb.property_seq'), building, id, pg_temp.ns('con'), pg_temp.dt('core', 'String'),
             'status', 'measured' from seed_height;
  `);
}
