import { describe, expect, it } from "vitest";
import {
  type FootprintFile,
  MAX_FOOTPRINTS,
  parseFootprintMapping,
  placeFootprints,
  readFootprints,
  sridOf,
} from "./footprints.ts";

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const square = (x: number, y: number, size: number, z?: number) => {
  const p = (a: number, b: number) => (z === undefined ? [a, b] : [a, b, z]);
  return [p(x, y), p(x + size, y), p(x + size, y + size), p(x, y + size), p(x, y)];
};
const feature = (geometry: unknown, properties: Record<string, unknown> = {}, id?: unknown) => ({
  type: "Feature",
  ...(id === undefined ? {} : { id }),
  properties,
  geometry,
});
const polygon = (...rings: unknown[]) => ({ type: "Polygon", coordinates: rings });

describe("readFootprints", () => {
  it("reads polygons with their numeric properties, labels and ids", () => {
    const read = readFootprints(
      bytes({
        type: "FeatureCollection",
        features: [
          feature(polygon(square(0, 0, 10)), { name: "Town hall", height: 12, floors: "3" }, 7),
          feature(polygon(square(20, 0, 10)), { height: "n/a" }),
        ],
      }),
    );
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.value.srid).toBe(4326);
    expect(read.value.checksum).toMatch(/^sha256:[0-9a-f]{64}$/);
    const [first, second] = read.value.footprints;
    expect(first).toMatchObject({ index: 0, label: "Town hall", name: "Town hall", id: 7 });
    expect(first?.numbers).toEqual({ height: 12, floors: 3 });
    expect(first?.rings).toHaveLength(1);
    expect(first?.rings[0]).toHaveLength(5);
    expect(first?.ground).toBeUndefined();
    expect(second).toMatchObject({ index: 1, label: "Feature 2", numbers: {} });
    expect(second?.name).toBeUndefined();
  });

  it("takes the ground from the lowest corner when every corner has a height", () => {
    const ring = square(0, 0, 10, 34);
    (ring[2] as number[])[2] = 33.5;
    const read = readFootprints(bytes(feature(polygon(ring))));
    expect(read.ok && read.value.footprints[0]?.ground).toBe(33.5);
  });

  it("accepts a MultiPolygon of one polygon", () => {
    const read = readFootprints(
      bytes(feature({ type: "MultiPolygon", coordinates: [[square(0, 0, 10)]] })),
    );
    expect(read.ok && read.value.footprints).toHaveLength(1);
  });

  it("keeps a polygon's courtyards as rings after its outline", () => {
    const read = readFootprints(bytes(feature(polygon(square(0, 0, 10), square(2, 2, 2)))));
    expect(read.ok && read.value.footprints[0]?.rings).toHaveLength(2);
  });

  it("skips what is not one polygon, saying why", () => {
    const read = readFootprints(
      bytes({
        type: "FeatureCollection",
        features: [
          feature({ type: "Point", coordinates: [0, 0] }),
          feature({ type: "MultiPolygon", coordinates: [[square(0, 0, 1)], [square(5, 5, 1)]] }),
          feature(
            polygon([
              [0, 0],
              ["a", 1],
            ]),
          ),
          feature(null),
        ],
      }),
    );
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.value.footprints).toEqual([]);
    expect(read.value.skipped.map((s) => s.problem)).toEqual([
      "It is a Point, not a Polygon.",
      expect.stringContaining("several polygons"),
      expect.stringContaining("positions"),
      "It has no geometry.",
    ]);
  });

  it("refuses what is not GeoJSON, has no features or is too large to review", () => {
    expect(readFootprints(new TextEncoder().encode("{"))).toEqual({
      ok: false,
      problems: ["The file is not JSON."],
    });
    expect(readFootprints(bytes({ type: "Polygon", coordinates: [] })).ok).toBe(false);
    expect(readFootprints(bytes({ type: "FeatureCollection", features: [] })).ok).toBe(false);
    const many = Array.from({ length: MAX_FOOTPRINTS + 1 }, (_, i) =>
      feature(polygon(square(i * 20, 0, 10))),
    );
    const read = readFootprints(bytes({ type: "FeatureCollection", features: many }));
    expect(read.ok).toBe(false);
  });

  it("refuses a crs it cannot name", () => {
    const read = readFootprints(
      bytes({
        type: "FeatureCollection",
        crs: { type: "name", properties: { name: "local grid" } },
        features: [],
      }),
    );
    expect(read).toEqual({ ok: false, problems: [expect.stringContaining("EPSG")] });
  });
});

describe("sridOf", () => {
  it("reads the EPSG code in its usual spellings and defaults to WGS 84", () => {
    const named = (name: string) => ({ type: "name", properties: { name } });
    expect(sridOf(undefined)).toBe(4326);
    expect(sridOf(named("urn:ogc:def:crs:OGC:1.3:CRS84"))).toBe(4326);
    expect(sridOf(named("EPSG:25833"))).toBe(25833);
    expect(sridOf(named("urn:ogc:def:crs:EPSG::25832"))).toBe(25832);
    expect(sridOf(named("http://www.opengis.net/def/crs/EPSG/0/3068"))).toBe(3068);
    expect(sridOf(named("local"))).toBeUndefined();
    expect(sridOf({})).toBeUndefined();
  });
});

describe("placeFootprints", () => {
  const file: FootprintFile = {
    srid: 25833,
    checksum: "sha256:0",
    skipped: [{ index: 1, label: "Feature 2", problem: "It has no geometry." }],
    footprints: [
      { index: 0, label: "A", rings: [], numbers: {} },
      { index: 2, label: "C", rings: [], numbers: {} },
    ],
  };

  it("checks each ring in the database CRS and keeps the file's order of what is skipped", () => {
    const { placed, skipped } = placeFootprints(file, [
      [
        [
          [0, 0],
          [0, 10],
          [10, 10],
          [10, 0],
          [0, 0],
        ],
        [
          [4, 4],
          [6, 4],
          [6, 6],
          [4, 6],
        ],
      ],
      [
        [
          [0, 0],
          [0.1, 0],
          [0, 0.1],
        ],
      ],
    ]);
    expect(placed).toHaveLength(1);
    expect(placed[0]?.footprint.area).toBeCloseTo(96);
    expect(placed[0]?.footprint.holes).toHaveLength(1);
    // Clockwise as given, counter-clockwise once checked.
    expect(placed[0]?.footprint.points.slice(0, 2)).toEqual([
      [10, 0],
      [10, 10],
    ]);
    expect(skipped.map((s) => [s.index, s.label])).toEqual([
      [1, "Feature 2"],
      [2, "C"],
    ]);
    expect(skipped[1]?.problem).toContain("smaller than");
  });
});

describe("parseFootprintMapping", () => {
  it("reads a height from a property or one value, and an optional ground", () => {
    expect(parseFootprintMapping({ include: [0, 2], height: { property: "h" } })).toEqual({
      include: [0, 2],
      height: { property: "h" },
    });
    expect(parseFootprintMapping({ include: [1], height: { value: 9 }, ground: 34.2 })).toEqual({
      include: [1],
      height: { value: 9 },
      ground: 34.2,
    });
  });

  it("says what is wrong with a malformed mapping", () => {
    expect(parseFootprintMapping(undefined)).toEqual(expect.any(String));
    expect(parseFootprintMapping({ include: ["a"], height: { value: 9 } })).toEqual(
      expect.any(String),
    );
    expect(parseFootprintMapping({ include: [0], height: {} })).toEqual(expect.any(String));
    expect(parseFootprintMapping({ include: [0], height: { value: 9 }, ground: "x" })).toEqual(
      expect.any(String),
    );
  });
});
