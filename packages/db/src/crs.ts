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

/** The EPSG codes of a CRS's plan coordinates and, for a compound one, of its heights. */
export interface CrsParts {
  readonly plan: number;
  readonly height?: number;
}

/** The parts of EPSG:`srid`: two when PostGIS knows it as a compound CRS, else the code itself. */
export async function crsParts(db: Queryable, srid: number): Promise<CrsParts> {
  const { rows } = await db.query<{ srtext: string }>(
    "select srtext from spatial_ref_sys where srid = $1 and srtext like 'COMPD_CS%'",
    [srid],
  );
  // COMPD_CS["…",PROJCS[…,AUTHORITY["EPSG","25832"]],VERT_CS[…,AUTHORITY["EPSG","5783"]],…]
  const parts = /AUTHORITY\["EPSG","(\d+)"\]\],VERT_CS\[.*AUTHORITY\["EPSG","(\d+)"\]\],/.exec(
    rows[0]?.srtext ?? "",
  );
  return parts === null ? { plan: srid } : { plan: Number(parts[1]), height: Number(parts[2]) };
}

/** A CRS a new model can be made in. */
export interface CrsChoice {
  /** The EPSG code. */
  readonly srid: number;
  /** Its name, e.g. `ETRS89 / UTM zone 33N`. */
  readonly name: string;
}

/**
 * The projected EPSG CRSs PostGIS knows, compound ones with heights included, whose code starts
 * with `text` or whose name holds each of its words: `25833`, `EPSG:25833`, `utm 33n`. An exact
 * code comes first, then by code; at most `limit`.
 */
export async function searchProjectedCrs(
  db: Queryable,
  text: string,
  limit = 20,
): Promise<CrsChoice[]> {
  const query = text.trim().replace(/^epsg:\s*/i, "");
  if (query === "") return [];
  const code = /^\d+$/.test(query) ? query : null;
  const patterns =
    code === null ? query.split(/\s+/).map((w) => `%${w.replace(/[\\%_]/g, "\\$&")}%`) : [];
  const { rows } = await db.query<CrsChoice>(
    `select srid, name
       from (select srid, substring(srtext from '^[A-Z_]+\\["([^"]+)"') as name
               from spatial_ref_sys
              where auth_name = 'EPSG' and srtext ~ '^(PROJCS|COMPD_CS)'
                -- A compound CRS can be geographic in plan (JGD2011 + height).
                and not coalesce(proj4text ~ '\\+proj=(longlat|latlong)', false)) as crs
      where ($1::text is null or srid::text like $1 || '%') and name ilike all ($2::text[])
      order by srid::text = $1 desc, srid
      limit $3`,
    [code, patterns, limit],
  );
  return rows;
}
