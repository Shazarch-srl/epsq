/**
 * Triangles out of a binary glTF 2.0 file (Khronos glTF 2.0 specification, "GLB File Format
 * Specification"), as Blender exports them. Only what an import package needs: the default
 * scene's mesh nodes with their transforms, triangle primitives, float positions.
 */
import type { Vec3 } from "./planarity.ts";

export type Triangle = readonly [Vec3, Vec3, Vec3];

/** One mesh node of the scene: its name, index and triangles in the glTF (Y-up) frame. */
export interface GlbObject {
  readonly node: number;
  readonly name: string;
  readonly triangles: readonly Triangle[];
}

type Mat4 = readonly number[];

interface Gltf {
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: {
    name?: string;
    mesh?: number;
    children?: number[];
    matrix?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
  }[];
  meshes?: {
    primitives: { attributes: { POSITION?: number }; indices?: number; mode?: number }[];
  }[];
  accessors?: {
    bufferView?: number;
    byteOffset?: number;
    componentType: number;
    count: number;
    type: string;
  }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
}

const MAGIC = 0x46546c67; // "glTF"
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const TRIANGLES = 4;
const FLOAT = 5126;
const INDEX_SIZE: Readonly<Record<number, number>> = { 5121: 1, 5123: 2, 5125: 4 };

/** The mesh nodes of a GLB file, or why it cannot be read. */
export function readGlb(
  bytes: Uint8Array,
): { ok: true; objects: GlbObject[] } | { ok: false; problem: string } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== MAGIC || view.getUint32(4, true) !== 2) {
    return { ok: false, problem: "geometry.glb is not a glTF 2.0 binary file." };
  }
  let gltf: Gltf | undefined;
  let bin: Uint8Array | undefined;
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const length = view.getUint32(at, true);
    const type = view.getUint32(at + 4, true);
    const chunk = bytes.subarray(at + 8, at + 8 + length);
    if (type === JSON_CHUNK) gltf = JSON.parse(new TextDecoder().decode(chunk)) as Gltf;
    if (type === BIN_CHUNK) bin = chunk;
    at += 8 + length;
  }
  if (gltf === undefined) return { ok: false, problem: "geometry.glb has no JSON chunk." };
  const doc = gltf;

  const problems: string[] = [];
  const accessor = (
    index: number | undefined,
  ): { data: DataView; stride: number; a: NonNullable<Gltf["accessors"]>[number] } | undefined => {
    const a = index === undefined ? undefined : doc.accessors?.[index];
    const bv = a?.bufferView === undefined ? undefined : doc.bufferViews?.[a.bufferView];
    if (a === undefined || bv === undefined || bin === undefined || bv.buffer !== 0)
      return undefined;
    const start = bin.byteOffset + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const size = a.type === "VEC3" ? 12 : (INDEX_SIZE[a.componentType] ?? 4);
    const stride = bv.byteStride ?? size;
    if (
      (bv.byteOffset ?? 0) + (a.byteOffset ?? 0) + stride * (a.count - 1) + size >
      bin.byteLength
    ) {
      return undefined;
    }
    return { data: new DataView(bin.buffer, start), stride, a };
  };

  const objects: GlbObject[] = [];
  const visit = (
    index: number,
    parent: Mat4,
    top: { node: number; name: string; triangles: Triangle[] } | undefined,
  ) => {
    const node = doc.nodes?.[index];
    if (node === undefined) return;
    const matrix = multiply(parent, localMatrix(node));
    let target = top;
    if (node.mesh !== undefined && target === undefined) {
      target = { node: index, name: node.name ?? `node ${index}`, triangles: [] };
      objects.push(target);
    }
    for (const primitive of node.mesh === undefined
      ? []
      : (doc.meshes?.[node.mesh]?.primitives ?? [])) {
      if ((primitive.mode ?? TRIANGLES) !== TRIANGLES) {
        problems.push(`${node.name ?? index}: only triangle meshes are read.`);
        continue;
      }
      const positions = accessor(primitive.attributes.POSITION);
      if (
        positions === undefined ||
        positions.a.componentType !== FLOAT ||
        positions.a.type !== "VEC3"
      ) {
        problems.push(`${node.name ?? index}: positions are missing or not 32-bit floats.`);
        continue;
      }
      const point = (i: number): Vec3 =>
        transform(matrix, [
          positions.data.getFloat32(i * positions.stride, true),
          positions.data.getFloat32(i * positions.stride + 4, true),
          positions.data.getFloat32(i * positions.stride + 8, true),
        ]);
      const indices = primitive.indices === undefined ? undefined : accessor(primitive.indices);
      if (primitive.indices !== undefined && indices === undefined) {
        problems.push(`${node.name ?? index}: its indices cannot be read.`);
        continue;
      }
      const count = indices?.a.count ?? positions.a.count;
      const at = (k: number): number => {
        if (indices === undefined) return k;
        const size = INDEX_SIZE[indices.a.componentType];
        const offset = k * indices.stride;
        return size === 1
          ? indices.data.getUint8(offset)
          : size === 2
            ? indices.data.getUint16(offset, true)
            : indices.data.getUint32(offset, true);
      };
      for (let k = 0; k + 2 < count; k += 3) {
        target?.triangles.push([point(at(k)), point(at(k + 1)), point(at(k + 2))]);
      }
    }
    for (const child of node.children ?? []) visit(child, matrix, target);
  };
  const roots = doc.scenes?.[doc.scene ?? 0]?.nodes ?? [];
  for (const root of roots) visit(root, IDENTITY, undefined);
  if (problems.length > 0) return { ok: false, problem: problems.join(" ") };
  return { ok: true, objects };
}

/** glTF is Y-up, the database CRS Z-up: Blender's exporter maps (x, y, z) to (x, z, -y). */
export const zUp = ([x, y, z]: Vec3): Vec3 => [x, -z, y];

const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A node's local matrix, column-major as glTF stores it. */
function localMatrix(node: NonNullable<Gltf["nodes"]>[number]): Mat4 {
  if (node.matrix?.length === 16) return node.matrix;
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  const [qx, qy, qz, qw] = [x ?? 0, y ?? 0, z ?? 0, w ?? 1];
  const [a, b, c] = [sx ?? 1, sy ?? 1, sz ?? 1];
  return [
    (1 - 2 * (qy * qy + qz * qz)) * a,
    2 * (qx * qy + qz * qw) * a,
    2 * (qx * qz - qy * qw) * a,
    0,
    2 * (qx * qy - qz * qw) * b,
    (1 - 2 * (qx * qx + qz * qz)) * b,
    2 * (qy * qz + qx * qw) * b,
    0,
    2 * (qx * qz + qy * qw) * c,
    2 * (qy * qz - qx * qw) * c,
    (1 - 2 * (qx * qx + qy * qy)) * c,
    0,
    tx ?? 0,
    ty ?? 0,
    tz ?? 0,
    1,
  ];
}

function multiply(m: Mat4, n: Mat4): Mat4 {
  const out: number[] = [];
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += (m[k * 4 + row] ?? 0) * (n[col * 4 + k] ?? 0);
      out.push(sum);
    }
  }
  return out;
}

const transform = (m: Mat4, [x, y, z]: Vec3): Vec3 => [
  (m[0] ?? 0) * x + (m[4] ?? 0) * y + (m[8] ?? 0) * z + (m[12] ?? 0),
  (m[1] ?? 0) * x + (m[5] ?? 0) * y + (m[9] ?? 0) * z + (m[13] ?? 0),
  (m[2] ?? 0) * x + (m[6] ?? 0) * y + (m[10] ?? 0) * z + (m[14] ?? 0),
];
