import { describe, expect, it } from "vitest";
import { readGlb, type Triangle, zUp } from "./glb.ts";
import { meshBuilding } from "./mesh-import.ts";
import type { Vec3 } from "./planarity.ts";
import { photogrammetryHouse, writeGlb } from "./test-support.ts";

/** A unit cube's 12 triangles, counter-clockwise from outside. */
function cube(): Triangle[] {
  const v = (x: number, y: number, z: number): Vec3 => [x, y, z];
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): Triangle[] => [
    [a, b, c],
    [a, c, d],
  ];
  return [
    ...quad(v(0, 0, 0), v(0, 1, 0), v(1, 1, 0), v(1, 0, 0)), // bottom, facing down
    ...quad(v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1)), // top
    ...quad(v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1)),
    ...quad(v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1)),
    ...quad(v(1, 1, 0), v(0, 1, 0), v(0, 1, 1), v(1, 1, 1)),
    ...quad(v(0, 1, 0), v(0, 0, 0), v(0, 0, 1), v(0, 1, 1)),
  ];
}

describe("meshBuilding", () => {
  it("makes a closed mesh a solid with classified boundary surfaces", () => {
    const made = meshBuilding({ objectid: "b", triangles: cube(), lod: 2 });
    if (!made.ok) throw new Error(made.problem);
    const { feature, counts, closed } = made.building;
    expect(closed).toBe(true);
    expect(counts).toEqual({ ground: 2, wall: 8, roof: 2, "outer-ceiling": 0 });
    expect(feature.geometries[0]?.property).toBe("core:lod2Solid");
    expect(feature.children.map((c) => c.feature.className)).toEqual([
      "con:GroundSurface",
      "con:WallSurface",
      "con:WallSurface",
      "con:WallSurface",
      "con:WallSurface",
      "con:RoofSurface",
    ]);
  });

  it("keeps an open photogrammetry mesh as surfaces only, overhang undersides as outer ceilings", () => {
    const triangles = photogrammetryHouse({
      width: 10,
      depth: 8,
      eaves: 6,
      ridge: 9,
      overhang: 0.6,
      cell: 0.5,
      noise: 0.03,
      seed: 7,
    });
    const made = meshBuilding({ objectid: "h", triangles, lod: 2 });
    if (!made.ok) throw new Error(made.problem);
    const { feature, counts, closed } = made.building;
    expect(closed).toBe(false);
    expect(feature.geometries).toEqual([]);
    expect(counts.ground).toBe(0);
    expect(counts.wall).toBeGreaterThan(0);
    expect(counts.roof).toBeGreaterThan(0);
    expect(counts["outer-ceiling"]).toBeGreaterThan(0);
    expect(counts.wall + counts.roof + counts["outer-ceiling"]).toBe(triangles.length);
    for (const child of feature.children) {
      expect(child.feature.geometries[0]?.property).toBe("core:lod2MultiSurface");
    }
  });

  it("drops triangles without an area and refuses a mesh that has none", () => {
    const flat: Triangle = [
      [0, 0, 0],
      [1, 0, 0],
      [2, 0, 0],
    ];
    const made = meshBuilding({ objectid: "b", triangles: [...cube(), flat], lod: 3 });
    expect(made.ok && made.building.dropped).toBe(1);
    expect(made.ok && made.building.feature.geometries[0]?.property).toBe("core:lod3Solid");
    expect(meshBuilding({ objectid: "b", triangles: [flat], lod: 2 }).ok).toBe(false);
  });
});

describe("readGlb", () => {
  it("reads mesh nodes with their translation", () => {
    const bytes = writeGlb([
      { name: "House", triangles: cube(), translation: [10, 0, -5] },
      { name: "Shed", triangles: cube().slice(0, 2) },
    ]);
    const read = readGlb(bytes);
    if (!read.ok) throw new Error(read.problem);
    expect(read.objects.map((o) => [o.node, o.name, o.triangles.length])).toEqual([
      [0, "House", 12],
      [1, "Shed", 2],
    ]);
    expect(read.objects[0]?.triangles[0]?.[0]).toEqual([10, 0, -5]);
  });

  it("refuses bytes that are not GLB", () => {
    expect(readGlb(new Uint8Array(40)).ok).toBe(false);
  });

  it("turns glTF's Y-up into Z-up as Blender exports it", () => {
    // Blender writes its (x, y, z) as glTF (x, z, -y).
    expect(zUp([1, 3, -2])).toEqual([1, 2, 3]);
  });
});
