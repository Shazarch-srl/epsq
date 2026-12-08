/**
 * Imagery from a map service laid on the 3D view's surfaces (ADR-0022): which tiles or which
 * image to ask a service for, and where each vertex falls in it. Every vertex is placed in the
 * service's CRS by interpolating in a lattice the server transformed with PostGIS.
 */
import type { Vec3 } from "@epsq/geometry";

/** A tile matrix of a WMTS (OGC 07-057r7 §6.1), in the matrix set's CRS. */
export interface TileMatrix {
  readonly id: string;
  readonly scaleDenominator: number;
  /** The top-left corner's easting and northing, axes as east, north. */
  readonly topLeft: readonly [number, number];
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly matrixWidth: number;
  readonly matrixHeight: number;
}

/** A service as stored with its layer: what the editor read from its capabilities. */
export type ImageryService =
  | {
      readonly url: string;
      readonly protocol: "wms";
      readonly version: "1.3.0" | "1.1.1";
      readonly layers: string;
      readonly styles: string;
      readonly format: string;
      readonly srid: number;
    }
  | {
      readonly url: string;
      readonly protocol: "wmts";
      /** With {TileMatrix}, {TileRow} and {TileCol}. */
      readonly template: string;
      readonly srid: number;
      readonly matrices: readonly TileMatrix[];
    }
  | {
      /** With {z}, {x} and {y}. */
      readonly url: string;
      readonly protocol: "xyz";
      readonly srid: 3857;
    };

/** A box in a service's CRS, east and north. */
export interface Box {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Metres a pixel covers at a scale denominator: OGC's standard 0.28 mm pixel. */
const PIXEL = 0.00028;

/** Web Mercator's half circumference: XYZ tiles span it from -R to R. */
const MERCATOR = 20037508.342789244;

/** The tile matrices of an XYZ service (Web Mercator, 256 px tiles), zoom 0 to `levels - 1`. */
export function xyzMatrices(levels = 20): TileMatrix[] {
  return Array.from({ length: levels }, (_, z) => ({
    id: String(z),
    scaleDenominator: (2 * MERCATOR) / 256 / 2 ** z / PIXEL,
    topLeft: [-MERCATOR, MERCATOR] as const,
    tileWidth: 256,
    tileHeight: 256,
    matrixWidth: 2 ** z,
    matrixHeight: 2 ** z,
  }));
}

/** Metres per pixel in a matrix. */
export const resolutionOf = (matrix: TileMatrix) => matrix.scaleDenominator * PIXEL;

/** The tiles of a matrix that cover a box, and the box they cover together. */
export interface TileBlock {
  readonly matrix: TileMatrix;
  readonly columns: readonly [number, number];
  readonly rows: readonly [number, number];
  readonly box: Box;
}

/**
 * The coarsest matrix at least as fine as `resolution` (m/px) whose tiles over `box` are at
 * most `maxTiles`, else the finest that keeps to it; undefined when the box lies outside.
 */
export function tilesFor(
  matrices: readonly TileMatrix[],
  box: Box,
  resolution: number,
  maxTiles: number,
): TileBlock | undefined {
  const ordered = [...matrices].sort((a, b) => b.scaleDenominator - a.scaleDenominator);
  let chosen: TileBlock | undefined;
  for (const matrix of ordered) {
    const block = blockOf(matrix, box);
    if (block === undefined) continue;
    const count = (block.columns[1] - block.columns[0] + 1) * (block.rows[1] - block.rows[0] + 1);
    if (count > maxTiles) break;
    chosen = block;
    if (resolutionOf(matrix) <= resolution) break;
  }
  return chosen;
}

function blockOf(matrix: TileMatrix, box: Box): TileBlock | undefined {
  const res = resolutionOf(matrix);
  const [left, top] = matrix.topLeft;
  const spanX = res * matrix.tileWidth;
  const spanY = res * matrix.tileHeight;
  const column = (x: number) =>
    Math.min(matrix.matrixWidth - 1, Math.max(0, Math.floor((x - left) / spanX)));
  const row = (y: number) =>
    Math.min(matrix.matrixHeight - 1, Math.max(0, Math.floor((top - y) / spanY)));
  if (
    box.maxX < left ||
    box.minX > left + spanX * matrix.matrixWidth ||
    box.minY > top ||
    box.maxY < top - spanY * matrix.matrixHeight
  ) {
    return undefined;
  }
  const columns = [column(box.minX), column(box.maxX)] as const;
  const rows = [row(box.maxY), row(box.minY)] as const;
  return {
    matrix,
    columns,
    rows,
    box: {
      minX: left + columns[0] * spanX,
      maxX: left + (columns[1] + 1) * spanX,
      maxY: top - rows[0] * spanY,
      minY: top - (rows[1] + 1) * spanY,
    },
  };
}

/** A tile's address from a service's template. */
export function tileUrl(
  service: Extract<ImageryService, { protocol: "wmts" | "xyz" }>,
  matrix: TileMatrix,
  column: number,
  row: number,
): string {
  if (service.protocol === "xyz") {
    return service.url
      .replaceAll("{z}", matrix.id)
      .replaceAll("{x}", String(column))
      .replaceAll("{y}", String(row));
  }
  return service.template
    .replaceAll("{TileMatrix}", encodeURIComponent(matrix.id))
    .replaceAll("{TileRow}", String(row))
    .replaceAll("{TileCol}", String(column));
}

/**
 * A WMS GetMap request for a box (OGC 06-042 §7.3). Version 1.3.0 orders a geographic CRS's
 * axes as its EPSG definition does, latitude first for EPSG:4326 and 4258.
 */
export function getMapUrl(
  service: Extract<ImageryService, { protocol: "wms" }>,
  box: Box,
  width: number,
  height: number,
): string {
  const northFirst = service.version === "1.3.0" && LATITUDE_FIRST.has(service.srid);
  const bbox = northFirst
    ? [box.minY, box.minX, box.maxY, box.maxX]
    : [box.minX, box.minY, box.maxX, box.maxY];
  const params = {
    SERVICE: "WMS",
    VERSION: service.version,
    REQUEST: "GetMap",
    LAYERS: service.layers,
    STYLES: service.styles,
    FORMAT: service.format,
    TRANSPARENT: "TRUE",
    WIDTH: String(width),
    HEIGHT: String(height),
    [service.version === "1.3.0" ? "CRS" : "SRS"]: `EPSG:${service.srid}`,
    BBOX: bbox.join(","),
  };
  // The address may carry parameters of its own (a map file, or SERVICE already): keep those
  // that GetMap does not set, whatever their case.
  const url = new URL(service.url);
  for (const key of [...url.searchParams.keys()]) {
    if (Object.keys(params).some((k) => k.toLowerCase() === key.toLowerCase())) {
      url.searchParams.delete(key);
    }
  }
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

/** Geographic CRSs whose EPSG axis order is latitude first. */
const LATITUDE_FIRST = new Set([4326, 4258, 4937, 4979]);

/**
 * The CRS to ask a WMS for, from those it offers: the model's if it is there, else Web
 * Mercator, else WGS 84; undefined when it offers none of them.
 */
export function chooseSrid(offered: readonly number[], databaseSrid: number): number | undefined {
  return [databaseSrid, 3857, 4326].find((srid) => offered.includes(srid));
}

/** The EPSG code in a CRS name as capabilities give it; undefined for others. */
export function epsgOf(name: string): number | undefined {
  if (/CRS:?84$/i.test(name)) return 4326;
  const match = /EPSG(?::+|\/\d*\/?)(\d+)$/i.exec(name.trim());
  return match === null ? undefined : Number(match[1]);
}

/**
 * Directions on the ground at an Earth-centred point: east, north and the ellipsoid's normal
 * (WGS 84), so heights along the normal do not move a point in plan.
 */
export function groundFrame([x, y, z]: Vec3): { east: Vec3; north: Vec3; up: Vec3 } {
  const e2 = 0.00669437999014;
  const normal = norm([x, y, z / (1 - e2)]);
  const east = norm([-y, x, 0]);
  const north = cross(normal, east);
  return { east, north, up: normal };
}

/** A lattice over a box in plan: (n + 1)² points, row by row from the south-west. */
export interface Lattice {
  readonly origin: Vec3;
  readonly east: Vec3;
  readonly north: Vec3;
  readonly box: Box;
  readonly n: number;
  /** Earth-centred, to send to the server. */
  readonly points: readonly Vec3[];
}

/** A lattice over the plan extent of Earth-centred points, on the plane through `origin`. */
export function latticeOver(points: readonly Vec3[], origin: Vec3, n = 16): Lattice {
  const { east, north } = groundFrame(origin);
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of points) {
    const d = sub(p, origin);
    const [px, py] = [dot(d, east), dot(d, north)];
    [minX, minY, maxX, maxY] = [
      Math.min(minX, px),
      Math.min(minY, py),
      Math.max(maxX, px),
      Math.max(maxY, py),
    ];
  }
  // A margin keeps every point strictly inside.
  const margin = Math.max(1, (maxX - minX + maxY - minY) * 0.01);
  const box = {
    minX: minX - margin,
    minY: minY - margin,
    maxX: maxX + margin,
    maxY: maxY + margin,
  };
  const nodes: Vec3[] = [];
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const px = box.minX + ((box.maxX - box.minX) * i) / n;
      const py = box.minY + ((box.maxY - box.minY) * j) / n;
      nodes.push([
        origin[0] + east[0] * px + north[0] * py,
        origin[1] + east[1] * px + north[1] * py,
        origin[2] + east[2] * px + north[2] * py,
      ]);
    }
  }
  return { origin, east, north, box, n, points: nodes };
}

/** Each point in the service's CRS, interpolated in the lattice the server transformed. */
export function placeIn(
  lattice: Lattice,
  transformed: readonly Vec3[],
  points: readonly Vec3[],
): [number, number][] {
  const { box, n } = lattice;
  const node = (i: number, j: number) => transformed[j * (n + 1) + i] ?? [0, 0, 0];
  return points.map((p) => {
    const d = sub(p, lattice.origin);
    const fx = Math.min(
      n - 1e-9,
      Math.max(0, ((dot(d, lattice.east) - box.minX) / (box.maxX - box.minX)) * n),
    );
    const fy = Math.min(
      n - 1e-9,
      Math.max(0, ((dot(d, lattice.north) - box.minY) / (box.maxY - box.minY)) * n),
    );
    const [i, j] = [Math.floor(fx), Math.floor(fy)];
    const [u, v] = [fx - i, fy - j];
    const [a, b, c, e] = [node(i, j), node(i + 1, j), node(i, j + 1), node(i + 1, j + 1)];
    return [0, 1].map(
      (k) =>
        (a[k] as number) * (1 - u) * (1 - v) +
        (b[k] as number) * u * (1 - v) +
        (c[k] as number) * (1 - u) * v +
        (e[k] as number) * u * v,
    ) as [number, number];
  });
}

/** The box around points. */
export function boxOf(points: readonly (readonly [number, number])[]): Box {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    [minX, minY, maxX, maxY] = [
      Math.min(minX, x),
      Math.min(minY, y),
      Math.max(maxX, x),
      Math.max(maxY, y),
    ];
  }
  return { minX, minY, maxX, maxY };
}

/** Texture coordinates of points within an image covering `box`, v up from its bottom. */
export function uvsIn(points: readonly (readonly [number, number])[], box: Box): Float32Array {
  const uvs = new Float32Array(points.length * 2);
  const [w, h] = [box.maxX - box.minX, box.maxY - box.minY];
  points.forEach(([x, y], i) => {
    uvs[2 * i] = (x - box.minX) / w;
    uvs[2 * i + 1] = (y - box.minY) / h;
  });
  return uvs;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};
