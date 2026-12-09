/**
 * One current feature's surfaces and its shell with openings, as the roof and opening tools
 * read them.
 */
import { BUILDING_BOUNDARY_PROPERTY, FILLING_PROPERTY, type Shell3 } from "@epsq/geometry";
import { CLASS_NAME, CURRENT, FROM } from "./features.ts";
import type { Queryable } from "./queryable.ts";

/** A surface contained in a feature, as the roof tool reads it (`@epsq/geometry` ExistingSurface). */
export interface ContainedSurface {
  readonly objectid: string;
  readonly className: string;
  readonly rings: [number, number, number][][];
  /** It also has an LoD 3 geometry or openings (ADR-0024). */
  readonly lod3?: true;
  /** The feature also has a shape at this lower LoD, which the rings leave out. */
  readonly lowerLod?: string;
}

/**
 * The surfaces a current feature contains, each with the exterior rings of its polygons in the
 * database CRS at one LoD: the highest below 3 its surfaces have, as a model holding LoD 1 and
 * LoD 2 of the same surfaces (3DBAG) would otherwise stack two shapes; each says the lowest
 * other LoD below it the feature or its surfaces have. Solids (a part's own shell) are not
 * surfaces. Undefined when the feature is not current.
 */
export async function containedSurfaces(
  db: Queryable,
  id: number,
): Promise<ContainedSurface[] | undefined> {
  if (!(await isCurrent(db, id))) return undefined;
  const { rows } = await db.query<
    Omit<ContainedSurface, "lowerLod"> & { lod3: boolean; lower: string | null }
  >(
    `with surface_lods as (
       select gp.val_lod from citydb.property p
         join citydb.property gp on gp.feature_id = p.val_feature_id and gp.val_geometry_id is not null
        where p.feature_id = $1 and p.val_relation_type = 1 and gp.val_lod < '3'),
     lod as (select max(val_lod) from surface_lods),
     lower as (
       select min(val_lod) from (select val_lod from surface_lods union all
                                 select val_lod from citydb.property
                                  where feature_id = $1 and val_geometry_id is not null) l
        where val_lod < (table lod))
     select f.objectid, ${CLASS_NAME} as "className", (table lower) as lower,
            coalesce((select json_agg(
                (select json_agg(json_build_array(st_x(d.geom), st_y(d.geom), st_z(d.geom)) order by d.path)
                   from st_dumppoints(st_exteriorring(pp.geom)) d)
                order by g.id, pp.path)
               from citydb.geometry_data g
               join citydb.property gp on gp.val_geometry_id = g.id
                    and gp.val_lod is distinct from '3', st_dump(g.geometry) pp
              where g.feature_id = f.id and gp.val_lod is not distinct from (table lod)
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
    .map(({ lod3, lower, ...r }) => ({
      ...r,
      ...(lod3 ? { lod3: true as const } : {}),
      ...(lower === null ? {} : { lowerLod: lower }),
    }));
}

async function isCurrent(db: Queryable, id: number): Promise<boolean> {
  const { rows } = await db.query(`select 1 from citydb.feature f where f.id = $1 and ${CURRENT}`, [
    id,
  ]);
  return rows.length > 0;
}

type Rings = [number, number, number][][];

/**
 * A current feature's boundary surfaces as the opening and surface class tools read them
 * (`@epsq/geometry` Shell3): every polygon, holes included, by LoD, the openings each surface
 * holds, and whether it has anything besides its geometry.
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
    recorded: boolean;
  }>(
    `select f.objectid, ${CLASS_NAME} as "className", ${polygons("2")} as lod2,
            ${polygons("3")} as lod3,
            (exists (select 1 from citydb.property ap
                      where ap.feature_id = f.id and ap.parent_id is null
                        and ap.val_geometry_id is null and ap.val_feature_id is null)
              or exists (select 1 from citydb.property r
                          where r.val_feature_id = f.id and r.val_relation_type = 0)
              or exists (select 1 from citydb.geometry_data g
                           join citydb.surface_data_mapping m on m.geometry_data_id = g.id
                          where g.feature_id = f.id)) as recorded,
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
      ...(r.recorded ? { recorded: true as const } : {}),
    })),
  };
}
