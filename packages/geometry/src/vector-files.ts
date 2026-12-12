/**
 * Vector files read for map layers (ADR-0022): GeoJSON, Shapefile and the geometry of
 * GeoPackage rows (WKB behind a GeoPackage header). Geometries come out as GeoJSON objects in
 * the file's CRS, with their attributes; nothing is reprojected here.
 */

import { sridIn } from "./crs-name.ts";

/** A GeoJSON geometry (RFC 7946 §3.1), coordinates as the file gives them. */
export type VectorGeometry =
  | { readonly type: "Point"; readonly coordinates: readonly number[] }
  | { readonly type: "MultiPoint"; readonly coordinates: readonly (readonly number[])[] }
  | { readonly type: "LineString"; readonly coordinates: readonly (readonly number[])[] }
  | {
      readonly type: "MultiLineString";
      readonly coordinates: readonly (readonly (readonly number[])[])[];
    }
  | { readonly type: "Polygon"; readonly coordinates: readonly (readonly (readonly number[])[])[] }
  | {
      readonly type: "MultiPolygon";
      readonly coordinates: readonly (readonly (readonly (readonly number[])[])[])[];
    }
  | { readonly type: "GeometryCollection"; readonly geometries: readonly VectorGeometry[] };

export interface VectorFeature {
  readonly geometry: VectorGeometry;
  readonly properties: Readonly<Record<string, unknown>>;
}

export type VectorResult =
  | {
      readonly ok: true;
      readonly features: readonly VectorFeature[];
      /** The CRS's EPSG code, when the file says it. */
      readonly srid?: number;
      /** Features the file has without a geometry, left out. */
      readonly withoutGeometry: number;
    }
  | { readonly ok: false; readonly problem: string };

const TYPES = new Set([
  "Point",
  "MultiPoint",
  "LineString",
  "MultiLineString",
  "Polygon",
  "MultiPolygon",
  "GeometryCollection",
]);

/**
 * A GeoJSON text: a FeatureCollection, a Feature or a geometry. RFC 7946 puts coordinates in
 * longitude and latitude (EPSG:4326); an older `crs` member says another, and when it names no
 * EPSG code the CRS is left for the person to say.
 */
export function readGeoJson(text: string): VectorResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, problem: "The file is not JSON." };
  }
  if (!isObject(json)) return { ok: false, problem: "The file is not a GeoJSON object." };
  const items =
    json.type === "FeatureCollection" && Array.isArray(json.features)
      ? json.features
      : json.type === "Feature"
        ? [json]
        : [{ type: "Feature", geometry: json, properties: {} }];
  const features: VectorFeature[] = [];
  let withoutGeometry = 0;
  for (const item of items) {
    if (!isObject(item) || !isGeometry(item.geometry)) {
      withoutGeometry++;
      continue;
    }
    features.push({
      geometry: item.geometry,
      properties: isObject(item.properties) ? item.properties : {},
    });
  }
  if (features.length === 0) return { ok: false, problem: "The file has no geometries." };
  const srid = isObject(json.crs) ? namedSrid(json.crs) : 4326;
  return { ok: true, features, ...(srid === undefined ? {} : { srid }), withoutGeometry };
}

/** The EPSG code a GeoJSON `crs` member names (GeoJSON 2008 §3), if it does. */
function namedSrid(crs: Record<string, unknown>): number | undefined {
  const name = isObject(crs.properties) ? crs.properties.name : undefined;
  return typeof name === "string" ? sridIn(name) : undefined;
}

/** The files of a Shapefile: the geometries, and optionally attributes, CRS and encoding. */
export interface ShapefileParts {
  readonly shp: ArrayBuffer;
  readonly dbf?: ArrayBuffer;
  readonly prj?: string;
  readonly cpg?: string;
}

/**
 * A Shapefile (ESRI white paper, 1998): points, multipoints, lines and polygons, with Z kept
 * and M dropped; attributes from its dBase table, decoded as its `.cpg` says (Latin-1 without
 * one). Polygon rings are grouped as the format orders them: a clockwise ring starts a
 * polygon, the counter-clockwise rings after it are its holes.
 */
export function readShapefile(parts: ShapefileParts): VectorResult {
  try {
    return readShapefileOrThrow(parts);
  } catch {
    // A DataView read past the end: the file is cut short.
    return { ok: false, problem: "The Shapefile is damaged or incomplete." };
  }
}

function readShapefileOrThrow(parts: ShapefileParts): VectorResult {
  const view = new DataView(parts.shp);
  if (parts.shp.byteLength < 100 || view.getInt32(0, false) !== 9994) {
    return { ok: false, problem: "The .shp file is not a Shapefile." };
  }
  const decoder = decoderOf(parts.cpg);
  if (parts.dbf !== undefined && decoder === undefined) {
    return {
      ok: false,
      problem: `The attributes' encoding in the .cpg file, "${parts.cpg?.trim()}", is not read: save the Shapefile in UTF-8.`,
    };
  }
  const attributes =
    parts.dbf === undefined || decoder === undefined ? undefined : readDbf(parts.dbf, decoder);
  const features: VectorFeature[] = [];
  let withoutGeometry = 0;
  let offset = 100;
  let record = 0;
  while (offset + 12 <= parts.shp.byteLength) {
    const length = view.getInt32(offset + 4, false) * 2;
    const geometry = readShape(view, offset + 8);
    const properties = attributes?.[record] ?? {};
    if (geometry === undefined) withoutGeometry++;
    else features.push({ geometry, properties });
    offset += 8 + length;
    record++;
  }
  if (features.length === 0) return { ok: false, problem: "The Shapefile has no geometries." };
  const srid = parts.prj === undefined ? undefined : sridIn(parts.prj);
  return { ok: true, features, ...(srid === undefined ? {} : { srid }), withoutGeometry };
}

function readShape(view: DataView, at: number): VectorGeometry | undefined {
  const type = view.getInt32(at, true);
  const hasZ = type === 11 || type === 13 || type === 15 || type === 18;
  const base = hasZ ? type - 10 : type > 20 ? type - 20 : type;
  if (base === 1) {
    const point = [view.getFloat64(at + 4, true), view.getFloat64(at + 12, true)];
    if (hasZ) point.push(view.getFloat64(at + 20, true));
    return { type: "Point", coordinates: point };
  }
  if (base !== 3 && base !== 5 && base !== 8) return undefined;
  const parts = base === 8 ? 1 : view.getInt32(at + 36, true);
  const count = view.getInt32(at + (base === 8 ? 36 : 40), true);
  const pointsAt = at + (base === 8 ? 40 : 44 + 4 * parts);
  const zAt = pointsAt + 16 * count + 16;
  const points: number[][] = [];
  for (let i = 0; i < count; i++) {
    const p = [
      view.getFloat64(pointsAt + 16 * i, true),
      view.getFloat64(pointsAt + 16 * i + 8, true),
    ];
    if (hasZ) p.push(view.getFloat64(zAt + 8 * i, true));
    points.push(p);
  }
  if (count === 0) return undefined;
  if (base === 8) return { type: "MultiPoint", coordinates: points };
  const starts = Array.from({ length: parts }, (_, i) => view.getInt32(at + 44 + 4 * i, true));
  const rings = starts.map((start, i) => points.slice(start, starts[i + 1] ?? count));
  if (base === 3) {
    return rings.length === 1
      ? { type: "LineString", coordinates: rings[0] ?? [] }
      : { type: "MultiLineString", coordinates: rings };
  }
  const polygons: number[][][][] = [];
  for (const ring of rings) {
    const last = polygons.at(-1);
    if (signedArea(ring) < 0 || last === undefined) polygons.push([ring]);
    else last.push(ring);
  }
  return polygons.length === 1
    ? { type: "Polygon", coordinates: polygons[0] ?? [] }
    : { type: "MultiPolygon", coordinates: polygons };
}

/** Twice the signed area of a ring in plan: negative when clockwise. */
function signedArea(ring: readonly (readonly number[])[]): number {
  let sum = 0;
  for (let i = 0; i + 1 < ring.length; i++) {
    const [x0 = 0, y0 = 0] = ring[i] ?? [];
    const [x1 = 0, y1 = 0] = ring[i + 1] ?? [];
    sum += x0 * y1 - x1 * y0;
  }
  return sum;
}

/** A dBase III table's records, deleted ones as empty: one per shape, in order. */
function readDbf(
  buffer: ArrayBuffer,
  decoder: InstanceType<typeof TextDecoder>,
): Record<string, unknown>[] {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const count = view.getUint32(4, true);
  const headerLength = view.getUint16(8, true);
  const recordLength = view.getUint16(10, true);
  const fields: { name: string; type: string; length: number; at: number }[] = [];
  let at = 1;
  for (let f = 32; f + 32 <= headerLength && bytes[f] !== 0x0d; f += 32) {
    const name = decoder.decode(bytes.subarray(f, f + 11)).replace(/\0.*$/s, "");
    const length = bytes[f + 16] ?? 0;
    fields.push({ name, type: String.fromCharCode(bytes[f + 11] ?? 0), length, at });
    at += length;
  }
  const records: Record<string, unknown>[] = [];
  for (let r = 0; r < count; r++) {
    const start = headerLength + r * recordLength;
    const record: Record<string, unknown> = {};
    if (bytes[start] !== 0x2a) {
      for (const field of fields) {
        const raw = decoder
          .decode(bytes.subarray(start + field.at, start + field.at + field.length))
          .trim();
        record[field.name] = fieldValue(field.type, raw);
      }
    }
    records.push(record);
  }
  return records;
}

function fieldValue(type: string, raw: string): unknown {
  if (raw === "" || /^\*+$/.test(raw)) return null;
  if (type === "N" || type === "F") return Number.isFinite(Number(raw)) ? Number(raw) : raw;
  if (type === "L") return /^[YyTt]$/.test(raw) ? true : /^[NnFf]$/.test(raw) ? false : null;
  if (type === "D" && /^\d{8}$/.test(raw)) {
    return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
  }
  return raw;
}

/**
 * The decoder of the encoding a `.cpg` names, Latin-1 without one; undefined when it is not one
 * the platform reads. Programs write it their own way: `1252`, `ANSI 1252`, `ISO-88591`.
 */
function decoderOf(cpg: string | undefined): InstanceType<typeof TextDecoder> | undefined {
  const name = cpg?.trim().toLowerCase() ?? "";
  const iso = /^(?:iso)?[-_ ]?8859[-_ ]?(\d{1,2})$/.exec(name);
  const codePage = /^(?:ansi|cp|windows)?[-_ ]?(\d+)$/.exec(name);
  const label =
    name === ""
      ? "latin1"
      : /^(utf-?8|65001)$/.test(name)
        ? "utf-8"
        : iso !== null
          ? `iso-8859-${iso[1]}`
          : codePage !== null
            ? `windows-${codePage[1]}`
            : name;
  try {
    return new TextDecoder(label);
  } catch {
    // The platform has no such encoding: the caller says so.
    return undefined;
  }
}

/**
 * The geometry of a GeoPackage row (OGC 12-128r18 §2.1.3): its header, with the CRS's
 * `srs_id`, then WKB. Undefined for an empty geometry or one that cannot be read.
 */
export function readGeoPackageGeometry(
  blob: Uint8Array,
): { readonly geometry: VectorGeometry; readonly srsId: number } | undefined {
  if (blob.length < 8 || blob[0] !== 0x47 || blob[1] !== 0x50) return undefined;
  const flags = blob[3] ?? 0;
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const srsId = view.getInt32(4, (flags & 1) === 1);
  if ((flags & 0x10) !== 0) return undefined;
  const envelope = [0, 32, 48, 48, 64][(flags >> 1) & 7] ?? 0;
  const geometry = readWkb(blob.subarray(8 + envelope));
  return geometry === undefined ? undefined : { geometry, srsId };
}

/** A geometry in Well-Known Binary, ISO or extended: Z kept, M dropped; undefined if unreadable. */
export function readWkb(bytes: Uint8Array): VectorGeometry | undefined {
  try {
    return readWkbOrThrow(bytes);
  } catch {
    return undefined;
  }
}

function readWkbOrThrow(bytes: Uint8Array): VectorGeometry {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const read = (): VectorGeometry => {
    const little = view.getUint8(at) === 1;
    const code = view.getUint32(at + 1, little);
    at += 5;
    // EWKB flags its dimensions in the high bits, ISO WKB in the thousands.
    const ewkbZ = (code & 0x80000000) !== 0;
    const ewkbM = (code & 0x40000000) !== 0;
    if ((code & 0x20000000) !== 0) at += 4;
    const iso = code & 0x0fffffff;
    const type = iso % 1000;
    const dims = Math.floor(iso / 1000);
    const z = ewkbZ || dims === 1 || dims === 3;
    const m = ewkbM || dims === 2 || dims === 3;
    const point = (): number[] => {
      const p = [view.getFloat64(at, little), view.getFloat64(at + 8, little)];
      if (z) p.push(view.getFloat64(at + 16, little));
      at += 8 * (2 + (z ? 1 : 0) + (m ? 1 : 0));
      return p;
    };
    const count = () => {
      const n = view.getUint32(at, little);
      at += 4;
      return n;
    };
    const line = () => Array.from({ length: count() }, point);
    const polygon = () => Array.from({ length: count() }, line);
    switch (type) {
      case 1:
        return { type: "Point", coordinates: point() };
      case 2:
        return { type: "LineString", coordinates: line() };
      case 3:
        return { type: "Polygon", coordinates: polygon() };
      case 4:
        return { type: "MultiPoint", coordinates: members(count(), read, "Point") };
      case 5:
        return { type: "MultiLineString", coordinates: members(count(), read, "LineString") };
      case 6:
        return { type: "MultiPolygon", coordinates: members(count(), read, "Polygon") };
      case 7:
        return { type: "GeometryCollection", geometries: Array.from({ length: count() }, read) };
      default:
        throw new Error(`WKB geometry type ${iso} is not read`);
    }
  };
  return read();
}

function members<T>(n: number, read: () => VectorGeometry, type: VectorGeometry["type"]): T[] {
  return Array.from({ length: n }, () => {
    const member = read();
    if (member.type !== type || !("coordinates" in member)) {
      throw new Error(`a multi-geometry holds a ${member.type}`);
    }
    return member.coordinates as T;
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isGeometry(value: unknown): value is VectorGeometry {
  if (!isObject(value) || typeof value.type !== "string" || !TYPES.has(value.type)) return false;
  return value.type === "GeometryCollection"
    ? Array.isArray(value.geometries) && value.geometries.every(isGeometry)
    : Array.isArray(value.coordinates);
}
