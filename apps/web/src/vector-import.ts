/**
 * Vector files read in the editor for a map layer (ADR-0022): GeoJSON, a Shapefile with its
 * companion files, or a GeoPackage, whose SQLite is read with sql.js, loaded only then.
 */
import {
  readGeoJson,
  readGeoPackageGeometry,
  readShapefile,
  type VectorFeature,
  type VectorResult,
} from "@epsq/geometry";

/** File names a vector layer is read from; a Shapefile's companions come with its .shp. */
export const VECTOR_FILE = /\.(shp|gpkg)$/i;
export const VECTOR_ACCEPT = ".shp,.shx,.dbf,.prj,.cpg,.gpkg";
export const GEOJSON_FILE = /\.(geo)?json$/i;

/** What a vector file holds, the file its source names, and that file's SHA-256. */
export interface ReadVector {
  readonly result: VectorResult;
  readonly file: File;
  readonly sha256: string;
}

/** Read the vector data among `files`: the first .gpkg, .shp (with companions) or GeoJSON. */
export async function readVectorFiles(files: readonly File[]): Promise<ReadVector> {
  const main =
    files.find((f) => /\.(gpkg|shp)$/i.test(f.name)) ??
    files.find((f) => GEOJSON_FILE.test(f.name));
  if (main === undefined) {
    return {
      result: { ok: false, problem: "Choose a GeoJSON, a GeoPackage or a Shapefile's .shp." },
      file: files[0] as File,
      sha256: "",
    };
  }
  const bytes = new Uint8Array(await main.arrayBuffer());
  const sha256 = await sha256Of(bytes);
  if (/\.gpkg$/i.test(main.name))
    return { result: await readGeoPackage(bytes), file: main, sha256 };
  if (GEOJSON_FILE.test(main.name)) {
    return { result: readGeoJson(new TextDecoder().decode(bytes)), file: main, sha256 };
  }
  const stem = main.name.replace(/\.shp$/i, "").toLowerCase();
  const companion = (ext: string) => files.find((f) => f.name.toLowerCase() === `${stem}.${ext}`);
  const [dbf, prj, cpg] = [companion("dbf"), companion("prj"), companion("cpg")];
  const result = readShapefile({
    shp: bytes.buffer,
    ...(dbf === undefined ? {} : { dbf: await dbf.arrayBuffer() }),
    ...(prj === undefined ? {} : { prj: await prj.text() }),
    ...(cpg === undefined ? {} : { cpg: await cpg.text() }),
  });
  return { result, file: main, sha256 };
}

export async function sha256Of(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The features of a GeoPackage's feature tables (OGC 12-128r18 §2.1), every column but the
 * geometry an attribute. One CRS for the layer: tables in another are left out.
 */
async function readGeoPackage(bytes: Uint8Array): Promise<VectorResult> {
  const [{ default: initSqlJs }, { default: wasm }] = await Promise.all([
    import("sql.js"),
    import("sql.js/dist/sql-wasm-browser.wasm?url"),
  ]);
  const SQL = await initSqlJs({ locateFile: () => wasm });
  let db: InstanceType<typeof SQL.Database>;
  try {
    db = new SQL.Database(bytes);
  } catch {
    return { ok: false, problem: "The file is not a GeoPackage (SQLite)." };
  }
  try {
    const rows = (sql: string) => {
      const [result] = db.exec(sql);
      return (result?.values ?? []).map((values) =>
        Object.fromEntries((result?.columns ?? []).map((c, i) => [c, values[i]])),
      );
    };
    let tables: Record<string, unknown>[];
    try {
      tables = rows(
        `select c.table_name, c.column_name, s.organization, s.organization_coordsys_id
           from gpkg_geometry_columns c
           join gpkg_spatial_ref_sys s on s.srs_id = c.srs_id`,
      );
    } catch {
      return { ok: false, problem: "The file is not a GeoPackage: it has no geometry columns." };
    }
    const first = tables[0];
    if (first === undefined) return { ok: false, problem: "The GeoPackage has no feature tables." };
    const srid =
      String(first.organization).toUpperCase() === "EPSG"
        ? Number(first.organization_coordsys_id)
        : undefined;
    const features: VectorFeature[] = [];
    let withoutGeometry = 0;
    for (const table of tables) {
      if (table.organization_coordsys_id !== first.organization_coordsys_id) continue;
      const name = String(table.table_name).replaceAll('"', '""');
      const geometryColumn = String(table.column_name);
      for (const row of rows(`select * from "${name}"`)) {
        const blob = row[geometryColumn];
        const read = blob instanceof Uint8Array ? readGeoPackageGeometry(blob) : undefined;
        if (read === undefined) {
          withoutGeometry++;
          continue;
        }
        const properties: Record<string, unknown> = {
          ...(tables.length > 1 ? { table: table.table_name } : {}),
        };
        for (const [key, value] of Object.entries(row)) {
          if (key !== geometryColumn && !(value instanceof Uint8Array)) properties[key] = value;
        }
        features.push({ geometry: read.geometry, properties });
      }
    }
    if (features.length === 0) return { ok: false, problem: "The GeoPackage has no geometries." };
    return { ok: true, features, ...(srid === undefined ? {} : { srid }), withoutGeometry };
  } finally {
    db.close();
  }
}
