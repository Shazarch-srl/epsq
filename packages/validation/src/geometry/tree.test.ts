import { buildBuilding, type GeometryTree, toFootprint, type Vec3 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { checkGeometry } from "./tree.ts";

function building(): GeometryTree {
  const drawn = toFootprint([
    [390000, 5820000],
    [390012, 5820000],
    [390012, 5820008],
    [390000, 5820008],
  ]);
  if (!drawn.ok) throw new Error("expected a footprint");
  const built = buildBuilding({
    objectid: "b1",
    footprint: drawn.footprint,
    baseHeight: 34,
    eavesHeight: 6,
    lod: 2,
    roof: { type: "flat" },
  });
  if (!built.ok) throw new Error("expected a building");
  return built.feature;
}

describe("checkGeometry", () => {
  it("counts each polygon once, though the solid repeats its surfaces' polygons", () => {
    // A box: four walls, a roof and a ground surface.
    expect(checkGeometry(building())).toEqual({ polygons: 6, findings: [] });
  });

  it("reports what is wrong with the stored shape", () => {
    const b = building();
    const open: GeometryTree = {
      ...b,
      geometries: b.geometries.map((g) => ({
        geometry: { ...g.geometry, polygons: g.geometry.polygons.slice(1) },
      })),
    };
    const [gap, ...others] = checkGeometry(open).findings;
    expect(others).toEqual([]);
    expect([gap?.ruleId, gap?.details.val3dityCode]).toEqual(["geometry.invalid-shell", 302]);
    // Where the gap is: the four edges of the face left out, each as two points.
    const missing = b.geometries[0]?.geometry.polygons[0]?.exterior.map((p) => p.join());
    expect(gap?.at).toHaveLength(4);
    expect(new Set(gap?.at.flat().map((p) => p.join()))).toEqual(new Set(missing));
  });

  it("outlines a defective polygon, its ring closed", () => {
    // A wall with one corner 0.5 m out of the plane of the other three.
    const exterior: Vec3[] = [
      [390000, 5820000, 34],
      [390012, 5820000, 34],
      [390012, 5820000.5, 40],
      [390000, 5820000, 40],
    ];
    const wall: GeometryTree = {
      objectid: "w1",
      geometries: [
        {
          geometry: {
            type: "MultiSurface",
            objectid: "g1",
            polygons: [{ objectid: "p1", exterior }],
          },
        },
      ],
      children: [],
    };
    const [finding, ...others] = checkGeometry(wall).findings;
    expect(others).toEqual([]);
    expect(finding?.details.val3dityCode).toBe(203);
    expect(finding?.at).toEqual([[...exterior, exterior[0]]]);
  });
});
