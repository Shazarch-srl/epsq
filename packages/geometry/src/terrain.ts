/**
 * Terrain as a regular grid of heights, as mapping agencies publish DTMs (ADR-0021): read from
 * ESRI ASCII Grid and XYZ text here, from GeoTIFF in terrain-geotiff.ts, and meshed for the
 * 3D view at the detail asked for.
 */
import type { Vec3 } from "./planarity.ts";

/** Most cells a grid may have: a 4 × 4 km tile of 1 m cells, 64 MB of heights. */
export const MAX_CELLS = 16_000_000;

/**
 * Heights at the centres of a grid's cells, row by row from the north-west corner; NaN where
 * the file has none. Edges and cell sizes are in the grid's CRS.
 */
export interface TerrainGrid {
  readonly columns: number;
  readonly rows: number;
  /** The grid's west and north edges: cell (0, 0)'s centre is half a cell inside both. */
  readonly west: number;
  readonly north: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly heights: Float32Array;
  /** The horizontal CRS's EPSG code, when the file says it. */
  readonly srid?: number;
  /** The vertical datum's EPSG code, when the file says it. */
  readonly verticalSrid?: number;
}

export type GridResult =
  | { readonly ok: true; readonly grid: TerrainGrid }
  | { readonly ok: false; readonly problem: string };

/** Lowest and highest height of a grid, and how many cells have one. */
export function gridHeights(grid: TerrainGrid): {
  readonly min: number;
  readonly max: number;
  readonly known: number;
} {
  let [min, max, known] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0];
  for (const h of grid.heights) {
    if (Number.isNaN(h)) continue;
    known++;
    if (h < min) min = h;
    if (h > max) max = h;
  }
  return { min, max, known };
}

/** A grid's shape checked: positive sizes, as many heights as cells, not too many cells. */
export function checkedGrid(grid: TerrainGrid): GridResult {
  const { columns, rows, cellWidth, cellHeight } = grid;
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 2 || rows < 2) {
    return { ok: false, problem: "A terrain grid needs at least 2 columns and 2 rows." };
  }
  if (columns * rows > MAX_CELLS) {
    return {
      ok: false,
      problem: `The grid has ${(columns * rows).toLocaleString("en")} cells; at most ${MAX_CELLS.toLocaleString("en")} can be imported at once. Split the tile.`,
    };
  }
  if (!(cellWidth > 0 && cellHeight > 0)) {
    return { ok: false, problem: "The grid's cell size must be positive." };
  }
  if (![grid.west, grid.north].every(Number.isFinite)) {
    return { ok: false, problem: "The grid's position is not a number." };
  }
  if (grid.heights.length !== columns * rows) {
    return {
      ok: false,
      problem: `The grid has ${columns} × ${rows} cells but ${grid.heights.length} heights.`,
    };
  }
  if (gridHeights(grid).known === 0) return { ok: false, problem: "The grid has no heights." };
  return { ok: true, grid };
}

/**
 * ESRI ASCII Grid (`.asc`): a header (`ncols`, `nrows`, `xllcorner` or `xllcenter`,
 * `yllcorner` or `yllcenter`, `cellsize` or `dx` and `dy`, optional `nodata_value`), then the
 * heights row by row from the north.
 */
export function readAsciiGrid(text: string): GridResult {
  const header = new Map<string, number>();
  let at = 0;
  // Header lines start with a letter; the heights start at the first line that does not.
  for (;;) {
    const end = text.indexOf("\n", at);
    const line = text.slice(at, end === -1 ? text.length : end).trim();
    const match = /^([a-z_]+)\s+(\S+)$/i.exec(line);
    if (match === null) break;
    header.set((match[1] as string).toLowerCase(), Number(match[2]));
    at = end === -1 ? text.length : end + 1;
  }
  const columns = header.get("ncols");
  const rows = header.get("nrows");
  const cellWidth = header.get("dx") ?? header.get("cellsize");
  const cellHeight = header.get("dy") ?? header.get("cellsize");
  if (columns === undefined || rows === undefined || cellWidth === undefined) {
    return { ok: false, problem: "Not an ASCII Grid: ncols, nrows and cellsize are missing." };
  }
  const centred = header.has("xllcenter");
  const x = header.get("xllcorner") ?? header.get("xllcenter");
  const y = header.get("yllcorner") ?? header.get("yllcenter");
  if (x === undefined || y === undefined || cellHeight === undefined) {
    return { ok: false, problem: "Not an ASCII Grid: its lower-left corner is missing." };
  }
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns * rows > MAX_CELLS) {
    return checkedGrid({
      columns,
      rows,
      west: x,
      north: y,
      cellWidth,
      cellHeight,
      heights: new Float32Array(0),
    });
  }
  // ESRI's default when the header names none.
  const nodata = header.get("nodata_value") ?? -9999;
  const heights = new Float32Array(columns * rows);
  let count = 0;
  for (const token of numbers(text, at)) {
    if (count === heights.length) {
      return {
        ok: false,
        problem: `The grid has more heights than its ${columns} × ${rows} cells.`,
      };
    }
    heights[count++] = token === nodata ? Number.NaN : token;
  }
  if (count !== heights.length) {
    return { ok: false, problem: `The grid has ${count} heights for ${columns} × ${rows} cells.` };
  }
  return checkedGrid({
    columns,
    rows,
    west: centred ? x - cellWidth / 2 : x,
    north: (centred ? y - cellHeight / 2 : y) + rows * cellHeight,
    cellWidth,
    cellHeight,
    heights,
  });
}

/**
 * XYZ text (`.xyz`, `.txt`): one point per line, x, y and height separated by spaces, tabs,
 * commas or semicolons, as German states publish DGM1. The points must lie on a regular grid
 * (in any order); cells without a point have no height. A first line of names is skipped.
 */
export function readXyz(text: string): GridResult {
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  for (const line of text.split("\n")) {
    const parts = line.trim().split(/[\s,;]+/);
    if (parts.length < 3) continue;
    const [x, y, z] = parts.map(Number) as [number, number, number];
    // A line without three numbers is a header, or a blank.
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    xs.push(x);
    ys.push(y);
    zs.push(z);
  }
  if (zs.length === 0) return { ok: false, problem: "The file has no x y z lines." };
  const across = spacing(xs);
  const down = spacing(ys);
  if (across === undefined || down === undefined) {
    return { ok: false, problem: "The points do not lie on a regular grid of at least 2 × 2." };
  }
  const columns = Math.round((across.max - across.min) / across.step) + 1;
  const rows = Math.round((down.max - down.min) / down.step) + 1;
  if (columns * rows > MAX_CELLS) {
    return checkedGrid({
      columns,
      rows,
      west: 0,
      north: 0,
      cellWidth: across.step,
      cellHeight: down.step,
      heights: new Float32Array(0),
    });
  }
  const heights = new Float32Array(columns * rows).fill(Number.NaN);
  for (let i = 0; i < zs.length; i++) {
    const [x, y] = [xs[i] as number, ys[i] as number];
    const column = (x - across.min) / across.step;
    const row = (down.max - y) / down.step;
    // Off the grid by more than a hundredth of a cell: not a regular grid after all.
    if (Math.abs(column - Math.round(column)) > 0.01 || Math.abs(row - Math.round(row)) > 0.01) {
      return {
        ok: false,
        problem: `The point ${x} ${y} is not on the grid of ${across.step} × ${down.step} cells the others make.`,
      };
    }
    heights[Math.round(row) * columns + Math.round(column)] = zs[i] as number;
  }
  return checkedGrid({
    columns,
    rows,
    west: across.min - across.step / 2,
    north: down.max + down.step / 2,
    cellWidth: across.step,
    cellHeight: down.step,
    heights,
  });
}

/** Lowest, highest and the smallest gap between distinct values, if there are two. */
function spacing(values: readonly number[]) {
  const sorted = Float64Array.from(values).sort();
  const [min, max] = [sorted[0] as number, sorted[sorted.length - 1] as number];
  let step = Number.POSITIVE_INFINITY;
  // Values closer than a millimetre are the same coordinate written twice.
  for (let i = 1; i < sorted.length; i++) {
    const gap = (sorted[i] as number) - (sorted[i - 1] as number);
    if (gap > 0.001 && gap < step) step = gap;
  }
  return Number.isFinite(step) ? { min, max, step } : undefined;
}

/** The numbers of `text` from `start`, separated by white space. */
function* numbers(text: string, start: number): Generator<number> {
  for (const token of text.slice(start).split(/\s+/)) {
    if (token !== "") yield Number(token);
  }
}

/**
 * The grid's points at every `step`-th row and column (the last row and column always), in its
 * CRS, and the triangles between them where all three corners have a height.
 */
export function terrainSurface(
  grid: TerrainGrid,
  step: number,
): { readonly points: Vec3[]; readonly indices: number[] } {
  const along = (count: number) => {
    const at: number[] = [];
    for (let i = 0; i < count - 1; i += step) at.push(i);
    at.push(count - 1);
    return at;
  };
  const columns = along(grid.columns);
  const rows = along(grid.rows);
  const points: Vec3[] = [];
  const index = new Int32Array(columns.length * rows.length).fill(-1);
  rows.forEach((row, r) => {
    columns.forEach((column, c) => {
      const h = grid.heights[row * grid.columns + column] as number;
      if (Number.isNaN(h)) return;
      index[r * columns.length + c] = points.length;
      points.push([
        grid.west + (column + 0.5) * grid.cellWidth,
        grid.north - (row + 0.5) * grid.cellHeight,
        h,
      ]);
    });
  });
  const indices: number[] = [];
  for (let r = 0; r < rows.length - 1; r++) {
    for (let c = 0; c < columns.length - 1; c++) {
      const at = (dr: number, dc: number) => index[(r + dr) * columns.length + c + dc] as number;
      const [nw, ne, sw, se] = [at(0, 0), at(0, 1), at(1, 0), at(1, 1)];
      // Counter-clockwise seen from above: north is up, x grows east.
      if (nw >= 0 && sw >= 0 && se >= 0) indices.push(nw, sw, se);
      if (nw >= 0 && se >= 0 && ne >= 0) indices.push(nw, se, ne);
    }
  }
  return { points, indices };
}

/**
 * The grid's cells that meet a box in its CRS, as a grid of their own: the detail the 3D view
 * asks for near the camera. Undefined when fewer than two rows or columns meet it.
 */
export function gridWindow(
  grid: TerrainGrid,
  box: {
    readonly west: number;
    readonly south: number;
    readonly east: number;
    readonly north: number;
  },
): TerrainGrid | undefined {
  const c0 = Math.max(0, Math.floor((box.west - grid.west) / grid.cellWidth));
  const c1 = Math.min(grid.columns, Math.ceil((box.east - grid.west) / grid.cellWidth));
  const r0 = Math.max(0, Math.floor((grid.north - box.north) / grid.cellHeight));
  const r1 = Math.min(grid.rows, Math.ceil((grid.north - box.south) / grid.cellHeight));
  if (c1 - c0 < 2 || r1 - r0 < 2) return undefined;
  const columns = c1 - c0;
  const heights = new Float32Array((r1 - r0) * columns);
  for (let r = r0; r < r1; r++) {
    heights.set(
      grid.heights.subarray(r * grid.columns + c0, r * grid.columns + c1),
      (r - r0) * columns,
    );
  }
  return {
    ...grid,
    columns,
    rows: r1 - r0,
    west: grid.west + c0 * grid.cellWidth,
    north: grid.north - r0 * grid.cellHeight,
    heights,
  };
}

/**
 * The height at (`x`, `y`) in the grid's CRS, interpolated between the four cell centres
 * around it; within half a cell of the edge, the edge cells' own. Where one of the four has no
 * height, the nearest cell's; undefined off the grid or where that one has none either.
 */
export function heightAt(grid: TerrainGrid, x: number, y: number): number | undefined {
  const { columns, rows, heights } = grid;
  // Position in cells from the centre of cell (0, 0).
  const fx = (x - grid.west) / grid.cellWidth - 0.5;
  const fy = (grid.north - y) / grid.cellHeight - 0.5;
  if (!(fx >= -0.5 && fy >= -0.5 && fx <= columns - 0.5 && fy <= rows - 0.5)) return undefined;
  const c = Math.min(Math.max(Math.floor(fx), 0), columns - 2);
  const r = Math.min(Math.max(Math.floor(fy), 0), rows - 2);
  const tx = Math.min(Math.max(fx - c, 0), 1);
  const ty = Math.min(Math.max(fy - r, 0), 1);
  const at = (dr: number, dc: number) => heights[(r + dr) * columns + c + dc] as number;
  const [nw, ne, sw, se] = [at(0, 0), at(0, 1), at(1, 0), at(1, 1)];
  if ([nw, ne, sw, se].some(Number.isNaN)) {
    const nearest = at(Math.round(ty), Math.round(tx));
    return Number.isNaN(nearest) ? undefined : nearest;
  }
  return (nw * (1 - tx) + ne * tx) * (1 - ty) + (sw * (1 - tx) + se * tx) * ty;
}

/**
 * The lowest and highest terrain heights along a closed outline, sampled at least once per
 * cell on every edge, or at one point; undefined unless the grid has a height all along it.
 * The lowest is where the Berlin LoD 2 model puts a building's ground (R6, measured against
 * the DGM1: median 0.10 m below it).
 */
export function groundAlong(
  grid: TerrainGrid,
  points: readonly (readonly [number, number])[],
): { readonly lowest: number; readonly highest: number } | undefined {
  const step = Math.min(grid.cellWidth, grid.cellHeight);
  let [lowest, highest] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  const sample = (x: number, y: number) => {
    const h = heightAt(grid, x, y);
    if (h === undefined) return false;
    lowest = Math.min(lowest, h);
    highest = Math.max(highest, h);
    return true;
  };
  for (let i = 0; i < points.length; i++) {
    const [ax, ay] = points[i] as readonly [number, number];
    const [bx, by] = points[(i + 1) % points.length] as readonly [number, number];
    const n = points.length === 1 ? 0 : Math.ceil(Math.hypot(bx - ax, by - ay) / step);
    for (let k = 0; k <= n; k++) {
      const t = n === 0 ? 0 : k / n;
      if (!sample(ax + (bx - ax) * t, ay + (by - ay) * t)) return undefined;
    }
  }
  return points.length === 0 ? undefined : { lowest, highest };
}
