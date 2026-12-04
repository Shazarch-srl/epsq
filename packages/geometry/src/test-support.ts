/**
 * Meshes for tests: a GLB writer and a synthetic "photogrammetry" house, so tests need no
 * binary fixtures. Not used by the application.
 */
import type { Triangle } from "./glb.ts";
import type { Vec3 } from "./planarity.ts";

/** A GLB file with one mesh node per object (positions in the glTF Y-up frame). */
export function writeGlb(
  objects: readonly {
    readonly name: string;
    readonly triangles: readonly Triangle[];
    readonly translation?: Vec3;
  }[],
): Uint8Array {
  const chunks: Float32Array[] = objects.map((o) => new Float32Array(o.triangles.flat(2)));
  let offset = 0;
  const bufferViews = chunks.map((c) => {
    const view = { buffer: 0, byteOffset: offset, byteLength: c.byteLength };
    offset += c.byteLength;
    return view;
  });
  const json = {
    asset: { version: "2.0", generator: "gromatica test-support" },
    scene: 0,
    scenes: [{ nodes: objects.map((_, i) => i) }],
    nodes: objects.map((o, i) => ({
      name: o.name,
      mesh: i,
      ...(o.translation === undefined ? {} : { translation: o.translation }),
    })),
    meshes: objects.map((_, i) => ({ primitives: [{ attributes: { POSITION: i }, mode: 4 }] })),
    accessors: chunks.map((c, i) => ({
      bufferView: i,
      componentType: 5126,
      count: c.length / 3,
      type: "VEC3",
    })),
    bufferViews,
    buffers: [{ byteLength: offset }],
  };
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = Math.ceil(text.length / 4) * 4;
  const total = 12 + 8 + jsonLength + 8 + offset;
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.fill(0x20, 20, 20 + jsonLength);
  bytes.set(text, 20);
  const binAt = 20 + jsonLength;
  view.setUint32(binAt, offset, true);
  view.setUint32(binAt + 4, 0x004e4942, true);
  let at = binAt + 8;
  for (const c of chunks) {
    bytes.set(new Uint8Array(c.buffer), at);
    at += c.byteLength;
  }
  return bytes;
}

/**
 * A gabled house as photogrammetry delivers it, in a local Z-up frame: walls and roof split
 * into a grid of small triangles, every vertex jittered by up to `noise` metres (seeded, so
 * tests are repeatable), roof eaves overhanging the walls, and no bottom.
 */
export function photogrammetryHouse(options: {
  readonly width: number;
  readonly depth: number;
  readonly eaves: number;
  readonly ridge: number;
  readonly overhang: number;
  readonly cell: number;
  readonly noise: number;
  readonly seed: number;
}): Triangle[] {
  const { width: w, depth: d, eaves, ridge, overhang: o, cell, noise } = options;
  let state = options.seed >>> 0 || 1;
  const random = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) / 0xffffffff) * 2 - 1;
  };
  // Shared vertices get the same jitter, so the surface stays connected.
  const jitter = new Map<string, Vec3>();
  const point = (p: Vec3): Vec3 => {
    const key = p.map((c) => c.toFixed(4)).join(",");
    const known = jitter.get(key);
    if (known !== undefined) return known;
    const moved: Vec3 = [p[0] + random() * noise, p[1] + random() * noise, p[2] + random() * noise];
    jitter.set(key, moved);
    return moved;
  };
  const triangles: Triangle[] = [];
  /** A bilinear patch a→b→c→d (counter-clockwise from outside) as a grid of triangles. */
  const patch = (a: Vec3, b: Vec3, c: Vec3, dd: Vec3) => {
    const along = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / cell));
    const up = Math.max(1, Math.round(Math.hypot(dd[0] - a[0], dd[1] - a[1], dd[2] - a[2]) / cell));
    const at = (i: number, j: number): Vec3 => {
      const u = i / along;
      const v = j / up;
      const lerp = (k: 0 | 1 | 2) =>
        (1 - v) * ((1 - u) * a[k] + u * b[k]) + v * ((1 - u) * dd[k] + u * c[k]);
      return point([lerp(0), lerp(1), lerp(2)]);
    };
    for (let i = 0; i < along; i++) {
      for (let j = 0; j < up; j++) {
        const [p00, p10, p11, p01] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
        triangles.push([p00, p10, p11], [p00, p11, p01]);
      }
    }
  };
  const h = d / 2;
  // Walls, counter-clockwise from outside.
  patch([0, 0, 0], [w, 0, 0], [w, 0, eaves], [0, 0, eaves]);
  patch([w, d, 0], [0, d, 0], [0, d, eaves], [w, d, eaves]);
  patch([w, 0, 0], [w, d, 0], [w, d, eaves], [w, 0, eaves]);
  patch([0, d, 0], [0, 0, 0], [0, 0, eaves], [0, d, eaves]);
  // Gable triangles as thin patches up to the ridge.
  for (const [x, flip] of [
    [w, false],
    [0, true],
  ] as const) {
    const left: Vec3 = [x, flip ? d : 0, eaves];
    const right: Vec3 = [x, flip ? 0 : d, eaves];
    const top: Vec3 = [x, h, ridge];
    triangles.push([point(left), point(right), point(top)]);
  }
  // Roof slopes with overhang, and the overhang's underside.
  const drop = ((ridge - eaves) / h) * o;
  patch([-o, -o, eaves - drop], [w + o, -o, eaves - drop], [w + o, h, ridge], [-o, h, ridge]);
  patch([w + o, d + o, eaves - drop], [-o, d + o, eaves - drop], [-o, h, ridge], [w + o, h, ridge]);
  patch([-o, -o, eaves - drop], [-o, 0, eaves], [w + o, 0, eaves], [w + o, -o, eaves - drop]);
  patch([w + o, d + o, eaves - drop], [w + o, d, eaves], [-o, d, eaves], [-o, d + o, eaves - drop]);
  return triangles;
}
