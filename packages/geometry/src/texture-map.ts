/**
 * Textures laid on a plane (ADR-0025): a facade photo rectified to a wall's plane is mapped by
 * texture coordinates that are an affine function of the point, so any ring in that plane, made
 * later by an edit, gets its coordinates from the same function. Texture coordinates are
 * CityGML's: s across the image from its left edge, t up it from its bottom edge, both 0 to 1
 * (OGC 20-010, Appearance, TexCoordList).
 */
import type { Vec2 } from "./footprint.ts";
import {
  applyImageMap,
  type ImageMap,
  leastSquares,
  onPlane,
  type PlaneFrame,
  planeFrameOf,
} from "./image-map.ts";
import { newellNormal, openRing, type Vec3 } from "./planarity.ts";
import { triangulate } from "./triangulate.ts";
import { add, cross, dot, magnitude, scale, sub, unit } from "./vector.ts";

/** Texture coordinates as an affine function of a point on a plane. */
export interface TextureMap {
  /** A point on the plane, and its texture coordinates. */
  readonly origin: Vec3;
  readonly at: Vec2;
  /** How s and t grow along the plane, per metre. */
  readonly s: Vec3;
  readonly t: Vec3;
  /** The side the image is seen from unmirrored: s to the right, t up. */
  readonly normal: Vec3;
}

/** A point of a ring and its texture coordinates. */
export interface TexturedPoint {
  readonly at: Vec3;
  readonly st: Vec2;
}

/** How far (m) a ring's point may lie off the texture's plane, as `planeFrameOf` allows. */
const OFF_PLANE = 0.05;
/** How far, in texture coordinates, a point may be from the affine fit and still be on it. */
const OFF_FIT = 1e-3;

/**
 * The affine map the points follow, fitted by least squares; undefined when they do not lie on
 * one plane, do not span it, or their coordinates are not affine in it (a texture atlas, or a
 * photo mapped by a homography).
 */
export function fitTextureMap(points: readonly TexturedPoint[]): TextureMap | undefined {
  const frame = planeFrameOf(
    points.map((p) => p.at),
    [0, 0, 1],
    [0, 0, 1],
  );
  if (frame === undefined) return undefined;
  const rows = points.map((p) => [...onPlane(frame, p.at), 1]);
  const s = leastSquares(
    rows,
    points.map((p) => p.st[0]),
  );
  const t = leastSquares(
    rows,
    points.map((p) => p.st[1]),
  );
  if (s === undefined || t === undefined) return undefined;
  const [sa = 0, sb = 0, sc = 0] = s;
  const [ta = 0, tb = 0, tc = 0] = t;
  const off = points.some((p, i) => {
    const [u = 0, v = 0] = rows[i] ?? [];
    return (
      Math.abs(sa * u + sb * v + sc - p.st[0]) > OFF_FIT ||
      Math.abs(ta * u + tb * v + tc - p.st[1]) > OFF_FIT
    );
  });
  if (off) return undefined;
  return textureMapOn(frame, [sa, sb, sc], [ta, tb, tc]);
}

/**
 * The texture map of an image laid on a plane by `map` (plane metres → image pixels), when the
 * map is affine: a rectified image. Undefined for a photo still to be rectified.
 */
export function textureMapOfImage(
  frame: PlaneFrame,
  map: ImageMap,
  size: { readonly width: number; readonly height: number },
): TextureMap | undefined {
  const [a, b, c, d, e, f, g, h, i] = map;
  if (Math.abs(g) > 1e-12 || Math.abs(h) > 1e-12 || Math.abs(i) < 1e-12) return undefined;
  // s = column / width; t = 1 - row / height.
  const { width, height } = size;
  return textureMapOn(
    frame,
    [a / i / width, b / i / width, c / i / width],
    [-d / i / height, -e / i / height, 1 - f / i / height],
  );
}

/**
 * The texture map of an image laid by matched points; undefined when they do not map it by an
 * affine function: a photo still to be rectified.
 */
export function textureMapOfPoints(image: {
  readonly width: number;
  readonly height: number;
  readonly points: readonly { readonly image: Vec2; readonly at: Vec3 }[];
}): TextureMap | undefined {
  return fitTextureMap(
    image.points.map((p) => ({
      at: p.at,
      st: [p.image[0] / image.width, 1 - p.image[1] / image.height],
    })),
  );
}

function textureMapOn(
  frame: PlaneFrame,
  [sa, sb, sc]: Vec3,
  [ta, tb, tc]: Vec3,
): TextureMap | undefined {
  const s = add(scale(frame.x, sa), scale(frame.y, sb));
  const t = add(scale(frame.x, ta), scale(frame.y, tb));
  const normal = cross(s, t);
  if (magnitude(normal) < 1e-12) return undefined;
  return { origin: frame.origin, at: [sc, tc], s, t, normal: unit(normal) };
}

/** A point's texture coordinates, after moving it onto the plane. */
export function textureCoordinate(map: TextureMap, point: Vec3): Vec2 {
  const d = sub(point, map.origin);
  return [map.at[0] + dot(map.s, d), map.at[1] + dot(map.t, d)];
}

/**
 * The texture coordinates of a polygon's rings, closing points included as they are given;
 * undefined when the polygon leaves the texture's plane or faces away from it, so the image
 * would be seen mirrored.
 */
export function texturePolygon(
  map: TextureMap,
  rings: readonly (readonly Vec3[])[],
): Vec2[][] | undefined {
  const [exterior] = rings;
  if (exterior === undefined || exterior.length < 3) return undefined;
  const offPlane = rings.some((ring) =>
    ring.some((p) => Math.abs(dot(sub(p, map.origin), map.normal)) > OFF_PLANE),
  );
  if (offPlane || dot(newellNormal(exterior), map.normal) <= 0) return undefined;
  return rings.map((ring) => ring.map((p) => textureCoordinate(map, p)));
}

/** Whether a polygon's texture coordinates reach into the image, not only beside it. */
export function overlapsImage(coordinates: readonly (readonly Vec2[])[]): boolean {
  const exterior = coordinates[0] ?? [];
  const [s, t] = [exterior.map((p) => p[0]), exterior.map((p) => p[1])];
  return (
    Math.min(...s) < 1 - OFF_FIT &&
    Math.max(...s) > OFF_FIT &&
    Math.min(...t) < 1 - OFF_FIT &&
    Math.max(...t) > OFF_FIT
  );
}

/** Pixels, row by row from the top, four bytes each (red, green, blue, alpha). */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** The rectangle of a plane a rectified image covers, and its size in pixels. */
export interface Rectification {
  readonly min: Vec2;
  readonly max: Vec2;
  readonly width: number;
  readonly height: number;
}

/**
 * Where to rectify a photo laid on a plane by `map` (plane metres → photo pixels): the box
 * around `outline` (the surface on the plane), at the photo's finest detail on it, at most
 * `maxSide` pixels on the longer side. Undefined when the outline has no area or lies beyond
 * the photo's horizon.
 */
export function rectificationOf(
  map: ImageMap,
  outline: readonly Vec2[],
  maxSide: number,
): Rectification | undefined {
  if (outline.length < 3) return undefined;
  const min: Vec2 = [Math.min(...outline.map((p) => p[0])), Math.min(...outline.map((p) => p[1]))];
  const max: Vec2 = [Math.max(...outline.map((p) => p[0])), Math.max(...outline.map((p) => p[1]))];
  const [w, h] = [max[0] - min[0], max[1] - min[1]];
  if (w < 1e-6 || h < 1e-6) return undefined;
  // Pixels per metre where the photo is sharpest on the surface: its map's local scale.
  let density = 0;
  for (const p of outline) {
    const here = applyImageMap(map, p);
    const right = applyImageMap(map, [p[0] + 0.01, p[1]]);
    const up = applyImageMap(map, [p[0], p[1] + 0.01]);
    if (here === undefined || right === undefined || up === undefined) return undefined;
    const area = Math.abs(
      (right[0] - here[0]) * (up[1] - here[1]) - (right[1] - here[1]) * (up[0] - here[0]),
    );
    density = Math.max(density, Math.sqrt(area) / 0.01);
  }
  const k = Math.min(density, maxSide / Math.max(w, h));
  if (!(k > 0) || !Number.isFinite(k)) return undefined;
  return {
    min,
    max,
    width: Math.max(1, Math.round(w * k)),
    height: Math.max(1, Math.round(h * k)),
  };
}

/**
 * The photo resampled onto the rectangle: the image's top row at the top of the plane,
 * bilinear; pixels the photo does not reach are transparent.
 */
export function rectifyPixels(photo: Pixels, map: ImageMap, box: Rectification): Pixels {
  const { width, height } = box;
  const data = new Uint8ClampedArray(width * height * 4);
  const [du, dv] = [(box.max[0] - box.min[0]) / width, (box.max[1] - box.min[1]) / height];
  for (let j = 0; j < height; j++) {
    const v = box.max[1] - (j + 0.5) * dv;
    for (let i = 0; i < width; i++) {
      const at = applyImageMap(map, [box.min[0] + (i + 0.5) * du, v]);
      if (at === undefined) continue;
      sample(photo, at[0] - 0.5, at[1] - 0.5, data, (j * width + i) * 4);
    }
  }
  return { width, height, data };
}

function sample(photo: Pixels, x: number, y: number, out: Uint8ClampedArray, o: number) {
  if (!(x >= -0.5 && y >= -0.5 && x <= photo.width - 0.5 && y <= photo.height - 0.5)) return;
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - x0, y - y0];
  const at = (cx: number, cy: number) =>
    (Math.min(photo.height - 1, Math.max(0, cy)) * photo.width +
      Math.min(photo.width - 1, Math.max(0, cx))) *
    4;
  const [a, b, c, d] = [at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)];
  for (let k = 0; k < 4; k++) {
    const top = (photo.data[a + k] ?? 0) * (1 - fx) + (photo.data[b + k] ?? 0) * fx;
    const bottom = (photo.data[c + k] ?? 0) * (1 - fx) + (photo.data[d + k] ?? 0) * fx;
    out[o + k] = top * (1 - fy) + bottom * fy;
  }
}

/** The rectified image's corners, each a pixel and its place on the plane. */
export function rectifiedCorners(box: Rectification): { image: Vec2; plane: Vec2 }[] {
  const { min, max, width, height } = box;
  return [
    { image: [0, 0], plane: [min[0], max[1]] },
    { image: [width, 0], plane: [max[0], max[1]] },
    { image: [0, height], plane: [min[0], min[1]] },
    { image: [width, height], plane: [max[0], min[1]] },
  ];
}

/** The longer side (px) of a straightened photo: facade detail, light in the database and exports. */
const STRAIGHT_SIDE = 2048;

/** A photo straightened onto a surface's plane: a facade image whose corners lay it. */
export interface StraightPhoto {
  readonly pixels: Pixels;
  /** Whether the photo reaches the whole image; where it does not, the pixels are transparent. */
  readonly opaque: boolean;
  /** The image's corners and their places on the plane. */
  readonly corners: readonly { readonly image: Vec2; readonly plane: Vec2 }[];
}

/**
 * The photo laid on a plane by `map` (plane metres → photo pixels), straightened over the box
 * around `outline`, the surface on the plane; undefined when the map cannot place it there.
 */
export function straightenPhoto(
  photo: Pixels,
  map: ImageMap,
  outline: readonly Vec2[],
): StraightPhoto | undefined {
  const box = rectificationOf(map, outline, STRAIGHT_SIDE);
  if (box === undefined) return undefined;
  const pixels = rectifyPixels(photo, map, box);
  return {
    pixels,
    opaque: pixels.data.every((v, i) => i % 4 !== 3 || v === 255),
    corners: rectifiedCorners(box),
  };
}

/** A polygon with its texture coordinates, [s, t] per point of each ring. */
export interface TexturedRings {
  readonly rings: readonly (readonly Vec3[])[];
  readonly coordinates: readonly (readonly Vec2[])[];
}

/**
 * Triangles of textured polygons, to draw: their points, [s, t] per point and three indices
 * per triangle. A polygon without area is left out.
 */
export function texturedMesh(polygons: readonly TexturedRings[]): {
  points: Vec3[];
  uvs: number[];
  indices: number[];
} {
  const points: Vec3[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const { rings, coordinates } of polygons) {
    const [exterior, ...interiors] = rings;
    if (exterior === undefined) continue;
    const triangles = triangulate({
      exterior: [...exterior],
      interiors: interiors.map((r) => [...r]),
    });
    if (triangles.indices.length === 0) continue;
    // Each ring as `triangulate` opens it: its closing point repeats the first.
    const st = rings.flatMap((ring, r) => (coordinates[r] ?? []).slice(0, openRing(ring).length));
    const offset = points.length;
    points.push(...triangles.vertices);
    for (const [s = 0, t = 0] of st) uvs.push(s, t);
    indices.push(...triangles.indices.map((i) => i + offset));
  }
  return { points, uvs, indices };
}
