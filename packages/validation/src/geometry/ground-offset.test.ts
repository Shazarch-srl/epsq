import { buildBuilding, type GeometryTree, toFootprint } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { footingOf, type GroundUnder, groundOffset, joinGround } from "./ground-offset.ts";
import { checkGeometry } from "./tree.ts";

function building(baseHeight = 34): GeometryTree {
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
    baseHeight,
    eavesHeight: 6,
    lod: 2,
    roof: { type: "flat" },
  });
  if (!built.ok) throw new Error("expected a building");
  return built.feature;
}

const terrain = (lowest: number, verticalSrid: number | null = 7837): GroundUnder => ({
  lowest,
  highest: lowest + 1,
  layer: { name: "dgm1", ...(verticalSrid === null ? {} : { verticalSrid }) },
});

const check = (base: number, ground: GroundUnder) => {
  const footing = footingOf(building(base));
  if (footing === undefined) throw new Error("expected a footing");
  return groundOffset.check({ footing, ground }, groundOffset.defaults);
};

describe("footingOf", () => {
  it("is the lowest height and the ring of the face lying there", () => {
    const footing = footingOf(building(34));
    expect(footing?.base).toBe(34);
    expect(footing?.rings).toHaveLength(1);
    expect(footing?.rings[0]?.every(([, , z]) => z === 34)).toBe(true);
  });

  it("is none when no face lies flat at the lowest height", () => {
    const wall: GeometryTree = {
      objectid: "w1",
      geometries: [
        {
          geometry: {
            type: "MultiSurface",
            objectid: "g1",
            polygons: [
              {
                objectid: "p1",
                exterior: [
                  [0, 0, 0],
                  [1, 0, 0],
                  [1, 0, 1],
                  [0, 0, 0],
                ],
              },
            ],
          },
        },
      ],
      children: [],
    };
    expect(footingOf(wall)).toBeUndefined();
  });
});

describe("groundOffset", () => {
  it("leaves alone a feature within the tolerances, the limits included", () => {
    expect(check(34, terrain(34))).toEqual([]);
    expect(check(34.5, terrain(34))).toEqual([]);
    expect(check(32, terrain(34))).toEqual([]);
  });

  it("reports a feature standing above the terrain", () => {
    const [finding] = check(34.8, terrain(34));
    expect(finding).toMatchObject({
      ruleId: "geometry.ground-offset",
      severity: "warning",
      objectid: "b1",
      details: { base: 34.8, lowest: 34, offset: 0.8, terrain: "dgm1", verticalSrid: 7837 },
    });
    expect(finding?.message).toContain("stands 0.80 m above the terrain “dgm1”");
    expect(finding?.message).toContain("in EPSG:7837");
  });

  it("reports a feature sunk into the terrain, and a datum it does not know", () => {
    const [finding] = check(31.5, terrain(34, null));
    expect(finding?.message).toContain("is sunk 2.50 m into the terrain");
    expect(finding?.message).toContain("of unknown vertical datum");
    expect(finding?.details.offset).toBe(-2.5);
  });
});

describe("joinGround", () => {
  it("joins rings into the lowest and highest of all, or none when one is uncovered", () => {
    expect(joinGround([terrain(34), terrain(33)])).toEqual({
      lowest: 33,
      highest: 35,
      layer: { name: "dgm1", verticalSrid: 7837 },
    });
    expect(joinGround([terrain(34), undefined])).toBeUndefined();
    expect(joinGround([])).toBeUndefined();
  });
});

describe("checkGeometry with the terrain", () => {
  it("locates a stored feature off the ground at its footing", () => {
    const { findings } = checkGeometry(building(36), terrain(34));
    expect(findings.map((f) => f.ruleId)).toEqual(["geometry.ground-offset"]);
    expect(findings[0]?.at[0]).toHaveLength(5);
    expect(checkGeometry(building(36)).findings).toEqual([]);
  });
});
