/**
 * Renderer-neutral triangle meshes for many features, with a compact binary encoding so the
 * server can send thousands of buildings in one response (ADR-0009 spike).
 */
import type { Polygon, Vec3 } from "./planarity.ts";
import { triangulate } from "./triangulate.ts";

/** Earth-centred (EPSG:4978) meshes; positions are float32 offsets from `origin`. */
export interface MeshBatch {
  readonly origin: Vec3;
  /**
   * The features drawn, each with its own class, e.g. `bldg:Building`, and those they contain
   * (parts, surfaces): `parent` is the index of the containing feature, which comes first.
   */
  readonly features: readonly {
    readonly id: number;
    readonly objectid: string;
    readonly className: string;
    readonly parent?: number;
  }[];
  /** Class of the surface each vertex belongs to, e.g. `con:RoofSurface`. */
  readonly classes: readonly string[];
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** Per vertex: index into `features` of the feature whose geometry it is. */
  readonly featureIndex: Uint32Array;
  /** Per vertex: index into `classes`. */
  readonly classIndex: Uint16Array;
  readonly indices: Uint32Array;
}

/** One polygon to mesh, owned by `features[feature]`. */
export interface BatchSurface {
  readonly feature: number;
  readonly className: string;
  readonly polygon: Polygon;
}

/** Triangulate surfaces into one batch. Polygons without area are skipped. */
export function buildMeshBatch(
  origin: Vec3,
  features: MeshBatch["features"],
  surfaces: readonly BatchSurface[],
): MeshBatch {
  const classes: string[] = [];
  const positions: number[] = [];
  const normals: number[] = [];
  const featureIndex: number[] = [];
  const classIndex: number[] = [];
  const indices: number[] = [];

  for (const surface of surfaces) {
    const { vertices, indices: local, normal } = triangulate(surface.polygon);
    if (normal === undefined || local.length === 0) continue;
    let cls = classes.indexOf(surface.className);
    if (cls === -1) cls = classes.push(surface.className) - 1;
    const base = positions.length / 3;
    for (const [x, y, z] of vertices) {
      positions.push(x - origin[0], y - origin[1], z - origin[2]);
      normals.push(...normal);
      featureIndex.push(surface.feature);
      classIndex.push(cls);
    }
    for (const i of local) indices.push(base + i);
  }

  return {
    origin,
    features,
    classes,
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    featureIndex: Uint32Array.from(featureIndex),
    classIndex: Uint16Array.from(classIndex),
    indices: Uint32Array.from(indices),
  };
}

interface Header {
  readonly origin: Vec3;
  readonly features: MeshBatch["features"];
  readonly classes: readonly string[];
  readonly vertexCount: number;
  readonly indexCount: number;
}

/**
 * Layout: u32 header length · UTF-8 JSON header · padding to 4 bytes · positions · normals ·
 * featureIndex · indices · classIndex. Little-endian, as typed arrays are on every target.
 */
export function encodeMeshBatch(batch: MeshBatch): Uint8Array<ArrayBuffer> {
  const header: Header = {
    origin: batch.origin,
    features: batch.features,
    classes: batch.classes,
    vertexCount: batch.featureIndex.length,
    indexCount: batch.indices.length,
  };
  const json = new TextEncoder().encode(JSON.stringify(header));
  const start = align4(4 + json.length);
  const arrays = [
    batch.positions,
    batch.normals,
    batch.featureIndex,
    batch.indices,
    batch.classIndex,
  ];
  const size = arrays.reduce((total, a) => total + a.byteLength, start);
  const bytes = new Uint8Array(align4(size));
  new DataView(bytes.buffer).setUint32(0, json.length, true);
  bytes.set(json, 4);
  let offset = start;
  for (const array of arrays) {
    bytes.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), offset);
    offset += array.byteLength;
  }
  return bytes;
}

/** Inverse of `encodeMeshBatch`; typed arrays are views on `buffer`, not copies. */
export function decodeMeshBatch(buffer: ArrayBuffer): MeshBatch {
  const length = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as Header;
  const v = header.vertexCount;
  let offset = align4(4 + length);
  const take = <T>(make: (offset: number) => T, bytes: number): T => {
    const array = make(offset);
    offset += bytes;
    return array;
  };
  return {
    origin: header.origin,
    features: header.features,
    classes: header.classes,
    positions: take((o) => new Float32Array(buffer, o, v * 3), v * 12),
    normals: take((o) => new Float32Array(buffer, o, v * 3), v * 12),
    featureIndex: take((o) => new Uint32Array(buffer, o, v), v * 4),
    indices: take((o) => new Uint32Array(buffer, o, header.indexCount), header.indexCount * 4),
    classIndex: take((o) => new Uint16Array(buffer, o, v), v * 2),
  };
}

const align4 = (n: number) => Math.ceil(n / 4) * 4;

/**
 * One feature's surface given as triangles over shared points (terrain, ADR-0021), each point's
 * normal the average of its triangles' so the surface shades smoothly.
 */
export function surfaceMeshBatch(
  origin: Vec3,
  feature: MeshBatch["features"][number],
  className: string,
  points: readonly Vec3[],
  indices: readonly number[],
): MeshBatch {
  const positions = new Float32Array(points.length * 3);
  for (const [i, [x, y, z]] of points.entries()) {
    positions.set([x - origin[0], y - origin[1], z - origin[2]], i * 3);
  }
  const normals = new Float32Array(points.length * 3);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]] as [number, number, number];
    const [pa, pb, pc] = [points[a], points[b], points[c]] as [Vec3, Vec3, Vec3];
    const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    const v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    // The cross product, as long as the triangle is large: bigger triangles weigh more.
    const n = [
      (u[1] as number) * (v[2] as number) - (u[2] as number) * (v[1] as number),
      (u[2] as number) * (v[0] as number) - (u[0] as number) * (v[2] as number),
      (u[0] as number) * (v[1] as number) - (u[1] as number) * (v[0] as number),
    ];
    for (const i of [a, b, c]) {
      for (let k = 0; k < 3; k++)
        normals[i * 3 + k] = (normals[i * 3 + k] as number) + (n[k] as number);
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const length =
      Math.hypot(normals[i] as number, normals[i + 1] as number, normals[i + 2] as number) || 1;
    for (let k = 0; k < 3; k++) normals[i + k] = (normals[i + k] as number) / length;
  }
  return {
    origin,
    features: [feature],
    classes: [className],
    positions,
    normals,
    featureIndex: new Uint32Array(points.length),
    classIndex: new Uint16Array(points.length),
    indices: Uint32Array.from(indices),
  };
}
