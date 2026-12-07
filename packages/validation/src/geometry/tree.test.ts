import { buildBuilding, type GeometryTree, toFootprint } from "@epsq/geometry";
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
    expect(checkGeometry(open).findings.map((f) => [f.ruleId, f.details.val3dityCode])).toEqual([
      ["geometry.invalid-shell", 302],
    ]);
  });
});
