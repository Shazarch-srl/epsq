/**
 * The database CRS (3DCityDB's `database_srs`, fixed when the database is created) and whether
 * EPSq can measure shapes in it.
 */
import type { Queryable } from "./queryable.ts";

/** The database CRS: its EPSG code, and whether its plan coordinates are degrees. */
export interface DatabaseCrs {
  readonly srid: number;
  readonly geographic: boolean;
}

/** Reads the database CRS; throws when `database_srs` is empty (not a 3DCityDB). */
export async function databaseCrs(db: Queryable): Promise<DatabaseCrs> {
  // A geographic CRS, 3D or compound with heights (PLATEAU's EPSG:6697), has longlat in PROJ.
  const { rows } = await db.query<DatabaseCrs>(
    `select d.srid, coalesce(s.proj4text ~ '\\+proj=(longlat|latlong)'
                              or s.srtext ~ '^(GEOGCS|GEOGCRS|GEODCRS)', false) as geographic
       from citydb.database_srs d left join spatial_ref_sys s on s.srid = d.srid`,
  );
  const crs = rows[0];
  if (crs === undefined) throw new Error("citydb.database_srs is empty: is this a 3DCityDB?");
  return crs;
}

/**
 * Why shapes cannot be measured in this CRS, in words for the person; undefined when they can.
 * Tolerances, lengths and areas are metres, read on the stored coordinates: in degrees, a
 * centimetre would be a kilometre.
 */
export function measureRefusal(crs: DatabaseCrs): string | undefined {
  return crs.geographic
    ? `the database CRS, EPSG:${crs.srid}, is geographic: EPSq measures shapes in metres, so it needs a projected CRS`
    : undefined;
}
