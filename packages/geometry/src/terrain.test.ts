import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  gridWindow,
  groundAlong,
  heightAt,
  MAX_CELLS,
  readAsciiGrid,
  readXyz,
  type TerrainGrid,
  terrainSurface,
} from "./terrain.ts";
import { readGeoTiff } from "./terrain-geotiff.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`terrain-fixtures/${name}`, import.meta.url));

/** The fixture grid (terrain-fixtures/grid.asc): 7 × 5 cells of 1 m, one without a height. */
function expectFixture(grid: TerrainGrid | undefined, scale = 1) {
  expect(grid).toMatchObject({
    columns: 7,
    rows: 5,
    west: 392000,
    north: 5819005,
    cellWidth: 1,
    cellHeight: 1,
  });
  const heights = [...(grid?.heights ?? [])];
  // Row by row from the north-west corner.
  expect(heights[0]).toBeCloseTo(34.5 * scale, 4);
  expect(heights[6]).toBeCloseTo(35.1 * scale, 4);
  expect(heights[34]).toBeCloseTo(34.7 * scale, 4);
  expect(Number.isNaN(heights[16])).toBe(true);
  expect(heights.filter(Number.isNaN)).toHaveLength(1);
}

describe("readAsciiGrid", () => {
  it("takes -9999 for no height when the header names no nodata_value", () => {
    const read = readAsciiGrid(
      "ncols 2\nnrows 2\nxllcorner 0\nyllcorner 0\ncellsize 1\n1 2\n-9999 4\n",
    );
    expect(read.ok && [...read.grid.heights]).toEqual([1, 2, Number.NaN, 4]);
  });

  it("reads the header and the heights row by row from the north", () => {
    const read = readAsciiGrid(fixture("grid.asc").toString());
    expect(read.ok).toBe(true);
    expectFixture(read.ok ? read.grid : undefined);
  });

  it("places a grid given by its lower-left cell's centre", () => {
    const text = "ncols 2\nnrows 2\nxllcenter 10.5\nyllcenter 20.5\ncellsize 1\n1 2\n3 4\n";
    expect(readAsciiGrid(text)).toMatchObject({ ok: true, grid: { west: 10, north: 22 } });
  });

  it("refuses a file that is not one, or whose heights do not fill it", () => {
    expect(readAsciiGrid("x y z\n1 2 3")).toMatchObject({ ok: false });
    const short = "ncols 2\nnrows 2\nxllcorner 0\nyllcorner 0\ncellsize 1\n1 2 3\n";
    expect(readAsciiGrid(short)).toEqual({
      ok: false,
      problem: "The grid has 3 heights for 2 × 2 cells.",
    });
    const huge = `ncols ${MAX_CELLS}\nnrows 2\nxllcorner 0\nyllcorner 0\ncellsize 1\n`;
    expect(readAsciiGrid(huge)).toMatchObject({
      ok: false,
      problem: expect.stringContaining("Split the tile"),
    });
  });
});

describe("readXyz", () => {
  it("puts points given at cell centres, in any order, on their grid", () => {
    const lines = ["x;y;z"];
    const rows = ["1 2 3", "4 5 6"];
    for (const [r, row] of rows.entries()) {
      for (const [c, z] of row.split(" ").entries()) lines.push(`${100.5 + c};${201.5 - r};${z}`);
    }
    const read = readXyz(lines.reverse().join("\n"));
    expect(read).toMatchObject({
      ok: true,
      grid: { columns: 3, rows: 2, west: 100, north: 202, cellWidth: 1, cellHeight: 1 },
    });
    expect([...(read.ok ? read.grid.heights : [])]).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("leaves cells without a point empty, and refuses points off the grid", () => {
    const gap = readXyz("0 0 1\n2 0 1\n0 1 1\n1 1 1\n2 1 1\n");
    expect(gap.ok && Number.isNaN(gap.grid.heights[4])).toBe(true);
    expect(readXyz("0 0 1\n1 0 1\n0 1 1\n1.3 1 1\n")).toMatchObject({ ok: false });
    expect(readXyz("just words")).toEqual({ ok: false, problem: "The file has no x y z lines." });
  });
});

describe("readGeoTiff", () => {
  it.each(["plain.tif", "deflate-float-tiled.tif", "big-endian.tif", "cog-vertical.tif"])(
    "reads %s as GDAL wrote it",
    async (name) => {
      const read = await readGeoTiff(fixture(name));
      expect(read).toMatchObject({ ok: true, grid: { srid: 25833 } });
      expectFixture(read.ok ? read.grid : undefined);
    },
  );

  it("reads LZW with horizontal differencing, and the vertical datum", async () => {
    const read = await readGeoTiff(fixture("lzw-int16.tif"));
    expect(read.ok).toBe(true);
    // Scaled by GDAL from 34–36 m to 3400–3600, rounded to integers.
    const heights = [...(read.ok ? read.grid.heights : [])];
    expect(heights.slice(0, 3)).toEqual([3450, 3460, 3470]);
    expect(Number.isNaN(heights[16])).toBe(true);
    const cog = await readGeoTiff(fixture("cog-vertical.tif"));
    expect(cog.ok && cog.grid.verticalSrid).toBe(7837);
  });

  it("reads the first of two bands written with the floating-point predictor", async () => {
    const read = await readGeoTiff(fixture("two-bands-float.tif"));
    expectFixture(read.ok ? read.grid : undefined);
  });

  it("gives no height to the tiles a sparse file leaves out", async () => {
    // The fixture grid in the north-west tile of four.
    const read = await readGeoTiff(fixture("sparse.tif"));
    if (!read.ok) throw new Error(read.problem);
    expect(read.grid).toMatchObject({ columns: 32, rows: 32 });
    expect(read.grid.heights[0]).toBeCloseTo(34.5, 4);
    expect(read.grid.heights.filter((h) => !Number.isNaN(h))).toHaveLength(34);
  });

  it("refuses LZW data cut short, rather than read the rest as zeros", async () => {
    const bytes = new Uint8Array(fixture("lzw-int16.tif"));
    const view = new DataView(bytes.buffer);
    const first = view.getUint32(4, true);
    for (let i = 0; i < view.getUint16(first, true); i++) {
      const at = first + 2 + i * 12;
      // StripByteCounts (279), its values kept elsewhere: the first strip ends 8 bytes in.
      if (view.getUint16(at, true) === 279) view.setUint16(view.getUint32(at + 8, true), 8, true);
    }
    expect(await readGeoTiff(bytes)).toEqual({
      ok: false,
      problem: "The TIFF's image is cut short.",
    });
  });

  it("refuses what is not a GeoTIFF", async () => {
    expect(await readGeoTiff(new TextEncoder().encode("ncols 7\nnrows 5\n"))).toEqual({
      ok: false,
      problem: "Not a TIFF file.",
    });
    expect(await readGeoTiff(fixture("plain.tif").subarray(0, 200))).toMatchObject({ ok: false });
  });
});

describe("terrainSurface", () => {
  it("keeps every step-th point and the last, and leaves out triangles without heights", () => {
    const read = readAsciiGrid(fixture("grid.asc").toString());
    if (!read.ok) throw new Error(read.problem);
    const whole = terrainSurface(read.grid, 1);
    expect(whole.points).toHaveLength(34);
    expect(whole.points[0]).toEqual([392000.5, 5819004.5, expect.closeTo(34.5, 4)]);
    // 6 × 4 squares of two triangles, less the six that touch the cell without a height.
    expect(whole.indices.length / 3).toBe(48 - 6);
    const coarse = terrainSurface(read.grid, 3);
    // Columns 0, 3, 6 and rows 0, 3, 4.
    expect(coarse.points).toHaveLength(9);
    expect(coarse.indices.length / 3).toBe(8);
  });
});

describe("heightAt and groundAlong", () => {
  // 3 × 3 cells of 1 m from (100, 203): centres at x 100.5–102.5, y 202.5–200.5; one hole.
  const grid: TerrainGrid = {
    columns: 3,
    rows: 3,
    west: 100,
    north: 203,
    cellWidth: 1,
    cellHeight: 1,
    heights: Float32Array.from([10, 11, 12, 13, 14, 15, 16, 17, Number.NaN]),
  };

  it("cuts the cells meeting a box out as a grid of their own", () => {
    const window = gridWindow(grid, { west: 101.2, south: 200.5, east: 103.5, north: 202.5 });
    expect(window).toMatchObject({ columns: 2, rows: 3, west: 101, north: 203 });
    expect([...(window?.heights ?? [])]).toEqual([11, 12, 14, 15, 17, Number.NaN]);
    expect(gridWindow(grid, { west: 102.2, south: 200, east: 110, north: 203 })).toBeUndefined();
    expect(gridWindow(grid, { west: 0, south: 0, east: 10, north: 10 })).toBeUndefined();
  });

  it("gives a cell centre's height and interpolates between centres", () => {
    expect(heightAt(grid, 100.5, 202.5)).toBe(10);
    expect(heightAt(grid, 101, 202.5)).toBeCloseTo(10.5);
    expect(heightAt(grid, 101, 202)).toBeCloseTo(12);
  });

  it("keeps the edge cells' heights out to the grid's edge, and nothing beyond", () => {
    expect(heightAt(grid, 100, 203)).toBe(10);
    expect(heightAt(grid, 99.9, 202)).toBeUndefined();
    expect(heightAt(grid, 101, 203.1)).toBeUndefined();
  });

  it("takes the nearest cell next to a hole, and nothing in it", () => {
    expect(heightAt(grid, 101.9, 201.1)).toBe(14);
    expect(heightAt(grid, 102.1, 200.9)).toBeUndefined();
    expect(heightAt(grid, 102.5, 200.5)).toBeUndefined();
  });

  it("reads the lowest and highest along an outline, or at one point", () => {
    const outline: [number, number][] = [
      [100.5, 202.5],
      [101.5, 202.5],
      [101.5, 201.5],
      [100.5, 201.5],
    ];
    expect(groundAlong(grid, outline)).toEqual({ lowest: 10, highest: 14 });
    expect(groundAlong(grid, [[101.5, 201.5]])).toEqual({ lowest: 14, highest: 14 });
  });

  it("reads nothing when the outline leaves the grid or crosses a hole", () => {
    expect(
      groundAlong(grid, [
        [100.5, 202.5],
        [104, 202.5],
        [100.5, 201],
      ]),
    ).toBeUndefined();
    expect(groundAlong(grid, [[102.5, 200.5]])).toBeUndefined();
  });
});
