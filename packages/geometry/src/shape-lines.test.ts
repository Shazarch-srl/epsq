import { describe, expect, it } from "vitest";
import { buildBuilding, type Roof } from "./building.ts";
import { toFootprint } from "./footprint.ts";
import { placeAtHeight, shapeRings } from "./shape-lines.ts";

function house(roof: Roof) {
  const checked = toFootprint([
    [0, 0],
    [12, 0],
    [12, 8],
    [0, 8],
  ]);
  if (!checked.ok) throw new Error("the test's footprint is valid");
  const built = buildBuilding({
    objectid: "h",
    footprint: checked.footprint,
    baseHeight: 30,
    eavesHeight: 6,
    roof,
    lod: 2,
  });
  if (!built.ok) throw new Error("the test's house is valid");
  return built.feature;
}

describe("placeAtHeight", () => {
  it("takes the middle of the ridge of a gable roof", () => {
    expect(placeAtHeight(house({ type: "gable", ridgeHeight: 9 }), 39)).toEqual([6, 4, 39]);
  });

  it("takes the middle of the longest eaves", () => {
    const place = placeAtHeight(house({ type: "gable", ridgeHeight: 9 }), 36);
    expect(place?.[0]).toBe(6);
    expect([0, 8]).toContain(place?.[1]);
  });

  it("finds nothing where the shape does not reach", () => {
    expect(placeAtHeight(house({ type: "flat" }), 50)).toBeUndefined();
  });
});

describe("shapeRings", () => {
  it("gives every ring of the solid and of the surfaces that bound it", () => {
    const rings = shapeRings(house({ type: "flat" }));
    expect(rings.length).toBeGreaterThanOrEqual(6);
    expect(rings.every((ring) => ring[0]?.join() === ring.at(-1)?.join())).toBe(true);
  });
});
