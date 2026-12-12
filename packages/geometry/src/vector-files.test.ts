import { describe, expect, it } from "vitest";
import { readGeoJson, readGeoPackageGeometry, readShapefile, readWkb } from "./vector-files.ts";

describe("readGeoJson", () => {
  it("reads a FeatureCollection in longitude and latitude, leaving out features without a geometry", () => {
    const text = JSON.stringify({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [13.4, 52.5] },
          properties: { a: 1 },
        },
        { type: "Feature", geometry: null, properties: {} },
      ],
    });
    expect(readGeoJson(text)).toEqual({
      ok: true,
      features: [{ geometry: { type: "Point", coordinates: [13.4, 52.5] }, properties: { a: 1 } }],
      srid: 4326,
      withoutGeometry: 1,
    });
  });

  it("takes the EPSG code an older crs member names, and reads a bare geometry", () => {
    const text = JSON.stringify({
      type: "LineString",
      coordinates: [
        [392000, 5819000],
        [392010, 5819000],
      ],
      crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::25833" } },
    });
    expect(readGeoJson(text)).toMatchObject({
      ok: true,
      srid: 25833,
      features: [{ properties: {} }],
    });
  });

  it("leaves the CRS out when the crs member names no EPSG code, rather than take it for WGS 84", () => {
    const crs = { type: "name", properties: { name: "Monte Mario / Italy zone 1" } };
    const read = readGeoJson(JSON.stringify({ type: "Point", coordinates: [4e5, 5e6], crs }));
    expect(read.ok).toBe(true);
    expect(read).not.toHaveProperty("srid");
  });

  it("refuses what is not JSON or has no geometry", () => {
    expect(readGeoJson("{")).toEqual({ ok: false, problem: "The file is not JSON." });
    expect(readGeoJson('{"type":"FeatureCollection","features":[]}')).toMatchObject({ ok: false });
    expect(readGeoJson('{"type":"Point","coordinates":"x"}')).toMatchObject({ ok: false });
  });
});

/** A Shapefile of one polygon record (type 5 or 15) with the given rings, written by hand. */
function polygonShp(rings: number[][][], z = false): ArrayBuffer {
  const points = rings.flat();
  const content = 44 + 4 * rings.length + 16 * points.length + (z ? 16 + 8 * points.length : 0);
  const buffer = new ArrayBuffer(100 + 8 + content);
  const view = new DataView(buffer);
  view.setInt32(0, 9994, false);
  view.setInt32(24, buffer.byteLength / 2, false);
  view.setInt32(28, 1000, true);
  view.setInt32(32, z ? 15 : 5, true);
  view.setInt32(100, 1, false);
  view.setInt32(104, content / 2, false);
  let at = 108;
  view.setInt32(at, z ? 15 : 5, true);
  view.setInt32(at + 36, rings.length, true);
  view.setInt32(at + 40, points.length, true);
  let start = 0;
  rings.forEach((ring, i) => {
    view.setInt32(at + 44 + 4 * i, start, true);
    start += ring.length;
  });
  at += 44 + 4 * rings.length;
  for (const [x = 0, y = 0] of points) {
    view.setFloat64(at, x, true);
    view.setFloat64(at + 8, y, true);
    at += 16;
  }
  if (z) {
    at += 16;
    for (const p of points) {
      view.setFloat64(at, p[2] ?? 0, true);
      at += 8;
    }
  }
  return buffer;
}

/** A dBase III table with a text field NAME and a numeric field FLOORS, one record. */
function dbf(name: string, floors: number, deleted = false): ArrayBuffer {
  const fields = [
    { name: "NAME", type: "C", length: 10 },
    { name: "FLOORS", type: "N", length: 4 },
  ];
  const headerLength = 32 + 32 * fields.length + 1;
  const recordLength = 1 + 14;
  const bytes = new Uint8Array(headerLength + recordLength);
  const view = new DataView(bytes.buffer);
  view.setUint32(4, 1, true);
  view.setUint16(8, headerLength, true);
  view.setUint16(10, recordLength, true);
  fields.forEach((field, i) => {
    const f = 32 + 32 * i;
    bytes.set(new TextEncoder().encode(field.name), f);
    bytes[f + 11] = field.type.charCodeAt(0);
    bytes[f + 16] = field.length;
  });
  bytes[headerLength - 1] = 0x0d;
  bytes[headerLength] = deleted ? 0x2a : 0x20;
  // Latin-1: one byte per character.
  const text = `${name.padEnd(10)}${String(floors).padStart(4)}`;
  for (let i = 0; i < text.length; i++) bytes[headerLength + 1 + i] = text.charCodeAt(i);
  return bytes.buffer;
}

describe("readShapefile", () => {
  const outer = [
    [0, 0],
    [0, 10],
    [10, 10],
    [10, 0],
    [0, 0],
  ];
  const hole = [
    [2, 2],
    [4, 2],
    [4, 4],
    [2, 4],
    [2, 2],
  ];
  const other = [
    [20, 0],
    [20, 5],
    [25, 5],
    [20, 0],
  ];

  it("groups a clockwise ring with the counter-clockwise holes after it", () => {
    const read = readShapefile({ shp: polygonShp([outer, hole]) });
    expect(read).toEqual({
      ok: true,
      features: [{ geometry: { type: "Polygon", coordinates: [outer, hole] }, properties: {} }],
      withoutGeometry: 0,
    });
  });

  it("starts a new polygon at each clockwise ring, keeping heights", () => {
    const withZ = (ring: number[][]) => ring.map(([x = 0, y = 0]) => [x, y, 34]);
    const read = readShapefile({ shp: polygonShp([withZ(outer), withZ(other)], true) });
    expect(read).toMatchObject({
      ok: true,
      features: [
        { geometry: { type: "MultiPolygon", coordinates: [[withZ(outer)], [withZ(other)]] } },
      ],
    });
  });

  it("takes attributes, Latin-1 by default, and the CRS from the .prj", () => {
    const read = readShapefile({
      shp: polygonShp([outer]),
      dbf: dbf("Straße", 4),
      prj: 'PROJCS["ETRS_1989_UTM_Zone_33N"]',
    });
    expect(read).toMatchObject({
      ok: true,
      srid: 25833,
      features: [{ properties: { NAME: "Straße", FLOORS: 4 } }],
    });
    const deleted = readShapefile({ shp: polygonShp([outer]), dbf: dbf("x", 1, true) });
    expect(deleted).toMatchObject({ ok: true, features: [{ properties: {} }] });
  });

  it("decodes the attributes as the .cpg says, however it writes the encoding", () => {
    const named = (cpg: string) =>
      readShapefile({ shp: polygonShp([outer]), dbf: dbf("Straße", 4), cpg });
    for (const cpg of ["1252", "ANSI 1252", "ISO-8859-1", "ISO-88591", "88591"]) {
      expect(named(cpg), cpg).toMatchObject({
        ok: true,
        features: [{ properties: { NAME: "Straße" } }],
      });
    }
  });

  it("says which encoding it cannot read, rather than that the file is damaged", () => {
    const shp = polygonShp([outer]);
    expect(readShapefile({ shp, dbf: dbf("x", 1), cpg: "OEM 850" })).toEqual({
      ok: false,
      problem:
        'The attributes\' encoding in the .cpg file, "OEM 850", is not read: save the Shapefile in UTF-8.',
    });
    expect(readShapefile({ shp, cpg: "OEM 850" })).toMatchObject({ ok: true });
  });

  it("refuses a file that is not a Shapefile or is cut short", () => {
    expect(readShapefile({ shp: new ArrayBuffer(100) })).toMatchObject({ ok: false });
    const cut = polygonShp([outer]).slice(0, 150);
    expect(readShapefile({ shp: cut })).toEqual({
      ok: false,
      problem: "The Shapefile is damaged or incomplete.",
    });
  });
});

/** WKB of a point, little-endian, ISO 2D or 3D. */
function wkbPoint(coordinates: number[]): Uint8Array {
  const bytes = new Uint8Array(5 + 8 * coordinates.length);
  const view = new DataView(bytes.buffer);
  bytes[0] = 1;
  view.setUint32(1, coordinates.length === 3 ? 1001 : 1, true);
  coordinates.forEach((c, i) => {
    view.setFloat64(5 + 8 * i, c, true);
  });
  return bytes;
}

describe("readWkb", () => {
  it("reads ISO points with and without height", () => {
    expect(readWkb(wkbPoint([1, 2]))).toEqual({ type: "Point", coordinates: [1, 2] });
    expect(readWkb(wkbPoint([1, 2, 3]))).toEqual({ type: "Point", coordinates: [1, 2, 3] });
  });

  it("reads an EWKB multipoint with an SRID, big-endian, dropping M", () => {
    // Multipoint Z M with SRID 25833 holding one point (1, 2, 3, m = 9).
    const bytes = new Uint8Array(9 + 4 + 5 + 32);
    const view = new DataView(bytes.buffer);
    bytes[0] = 0;
    view.setUint32(1, 0xe0000004, false);
    view.setUint32(5, 25833, false);
    view.setUint32(9, 1, false);
    bytes[13] = 0;
    view.setUint32(14, 0xc0000001, false);
    [1, 2, 3, 9].forEach((c, i) => {
      view.setFloat64(18 + 8 * i, c, false);
    });
    expect(readWkb(bytes)).toEqual({ type: "MultiPoint", coordinates: [[1, 2, 3]] });
  });

  it("gives nothing for an unknown type or a cut geometry", () => {
    const unknown = wkbPoint([1, 2]);
    new DataView(unknown.buffer).setUint32(1, 17, true);
    expect(readWkb(unknown)).toBeUndefined();
    expect(readWkb(wkbPoint([1, 2]).subarray(0, 12))).toBeUndefined();
  });
});

describe("readGeoPackageGeometry", () => {
  /** A GeoPackage geometry blob: header with flags and srs_id, an envelope, then WKB. */
  function blob(flags: number, envelope: number, wkb: Uint8Array): Uint8Array {
    const bytes = new Uint8Array(8 + envelope + wkb.length);
    bytes.set([0x47, 0x50, 0, flags]);
    new DataView(bytes.buffer).setInt32(4, 25833, (flags & 1) === 1);
    bytes.set(wkb, 8 + envelope);
    return bytes;
  }

  it("skips the envelope the flags announce and gives the srs_id", () => {
    expect(readGeoPackageGeometry(blob(0b0000_0011, 32, wkbPoint([5, 6])))).toEqual({
      geometry: { type: "Point", coordinates: [5, 6] },
      srsId: 25833,
    });
    expect(readGeoPackageGeometry(blob(0b0000_0100, 48, wkbPoint([5, 6, 7])))).toMatchObject({
      geometry: { coordinates: [5, 6, 7] },
    });
  });

  it("gives nothing for an empty geometry or another blob", () => {
    expect(readGeoPackageGeometry(blob(0b0001_0001, 0, wkbPoint([5, 6])))).toBeUndefined();
    expect(readGeoPackageGeometry(wkbPoint([5, 6]))).toBeUndefined();
  });
});
