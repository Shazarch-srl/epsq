import { describe, expect, it } from "vitest";
import { buildMeshBatch, decodeMeshBatch, encodeMeshBatch } from "./mesh-batch.ts";
import type { Vec3 } from "./planarity.ts";
import { triangulate } from "./triangulate.ts";
import { cross, dot, sub, unit } from "./vector.ts";

const square = (z = 0): Vec3[] => [
  [0, 0, z],
  [10, 0, z],
  [10, 10, z],
  [0, 10, z],
  [0, 0, z],
];

function windingNormals(vertices: readonly Vec3[], indices: readonly number[]): number[] {
  const zs: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => vertices[indices[i + k] ?? 0] ?? [0, 0, 0]) as Vec3[];
    if (a === undefined || b === undefined || c === undefined) continue;
    zs.push((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  }
  return zs;
}

describe("triangulate", () => {
  it("splits a square into two triangles facing its normal", () => {
    const { vertices, indices, normal } = triangulate({ exterior: square() });
    expect(vertices).toHaveLength(4);
    expect(indices).toHaveLength(6);
    expect(normal).toEqual([0, 0, 1]);
    expect(windingNormals(vertices, indices).every((z) => z > 0)).toBe(true);
  });

  it("follows the ring orientation when the polygon faces down", () => {
    const { indices, vertices, normal } = triangulate({ exterior: square().reverse() });
    expect(normal).toEqual([0, 0, -1]);
    expect(windingNormals(vertices, indices).every((z) => z < 0)).toBe(true);
  });

  it("leaves holes empty", () => {
    const hole: Vec3[] = [
      [4, 4, 0],
      [4, 6, 0],
      [6, 6, 0],
      [6, 4, 0],
    ];
    const { indices } = triangulate({ exterior: square(), interiors: [hole] });
    expect(indices.length / 3).toBe(8);
  });

  it("handles vertical walls at large CRS coordinates", () => {
    const wall: Vec3[] = [
      [391000, 5820000, 35],
      [391016, 5820000, 35],
      [391016, 5820000, 43.5],
      [391000, 5820000, 43.5],
    ];
    const { indices, normal } = triangulate({ exterior: wall });
    expect(indices).toHaveLength(6);
    expect(normal?.[1]).toBeCloseTo(-1);
  });

  // A roof of Berlin's LoD 2 tile, with corners almost in line.
  const roof: Vec3[] = [
    [0, 0, 0],
    [45.717, 9.426, 0.703],
    [43.461, 10.637, 2.07],
    [-15.014, -0.345, 2.07],
    [-23.317, -4.807, -0.359],
    [-2.372, -0.489, -0.037],
  ];
  /** How far each triangle turns from the polygon's normal, in degrees. */
  const turns = ({ vertices, indices, normal }: ReturnType<typeof triangulate>) =>
    Array.from({ length: indices.length / 3 }, (_, t) => {
      const [a, b, c] = [0, 1, 2].map((k) => vertices[indices[3 * t + k] as number]) as [
        Vec3,
        Vec3,
        Vec3,
      ];
      const n = unit(cross(sub(b, a), sub(c, a)));
      return (Math.acos(Math.min(1, dot(n, normal as Vec3))) * 180) / Math.PI;
    });

  it("faces every triangle its polygon's way, whatever a sliver among them does", () => {
    expect(Math.max(...turns(triangulate({ exterior: roof })))).toBeLessThan(1);
    expect(Math.max(...turns(triangulate({ exterior: [...roof].reverse() })))).toBeLessThan(1);
  });

  it("returns no triangles for degenerate polygons", () => {
    const line: Vec3[] = [
      [0, 0, 0],
      [1, 0, 0],
      [2, 0, 0],
    ];
    expect(triangulate({ exterior: line })).toMatchObject({ indices: [], normal: undefined });
  });
});

describe("mesh batch", () => {
  const batch = buildMeshBatch(
    [100, 200, 300],
    [{ id: 7, objectid: "B7", className: "x:Building" }],
    [
      { feature: 0, className: "x:Roof", polygon: { exterior: square(310) } },
      { feature: 0, className: "x:Ground", polygon: { exterior: square(300).reverse() } },
    ],
  );

  it("stores positions relative to the origin with per-vertex feature and class", () => {
    expect(Array.from(batch.positions.slice(0, 3))).toEqual([-100, -200, 10]);
    expect(batch.classes).toEqual(["x:Roof", "x:Ground"]);
    expect(Array.from(batch.classIndex)).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    expect(Math.max(...batch.indices)).toBe(7);
  });

  it("round-trips through the binary encoding", () => {
    const bytes = encodeMeshBatch(batch);
    const decoded = decodeMeshBatch(bytes.buffer);
    expect(decoded.features).toEqual(batch.features);
    expect(decoded.positions).toEqual(batch.positions);
    expect(decoded.normals).toEqual(batch.normals);
    expect(decoded.indices).toEqual(batch.indices);
    expect(decoded.classIndex).toEqual(batch.classIndex);
  });
});
