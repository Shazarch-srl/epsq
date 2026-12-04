import { describe, expect, it } from "vitest";
import type { NewFeature } from "./feature-tree.ts";
import {
  buildObject,
  buildTree,
  MIN_SIZE,
  OBJECT_CLASSES,
  OBJECT_PRESETS,
  TREE_PRESETS,
  type TreeInput,
  treeAttributes,
} from "./objects.ts";
import { planarityDeviation, type Vec3 } from "./planarity.ts";
import { analyseShell } from "./shell.ts";

const at: Vec3 = [392_000.5, 5_819_000.25, 34.2];

/** The solid's polygons, checked as val3dity would: one closed, outward, planar shell. */
function expectValidSolid(feature: NewFeature) {
  const [geometry] = feature.geometries;
  expect(geometry?.property).toBe("core:lod2Solid");
  expect(geometry?.geometry.type).toBe("Solid");
  const polygons = geometry?.geometry.polygons ?? [];
  const shell = analyseShell(polygons);
  expect(shell).toMatchObject({ holeEdges: 0, nonManifoldEdges: 0, components: 1, flipped: [] });
  expect(shell.volume).toBeGreaterThan(0);
  for (const polygon of polygons) {
    expect(polygon.exterior[0]).toEqual(polygon.exterior.at(-1));
    expect(planarityDeviation(polygon)).toBeLessThan(1e-6);
  }
  expect(new Set(polygons.map((p) => p.objectid)).size).toBe(polygons.length);
  return shell;
}

const tree: TreeInput = {
  objectid: "t1",
  at,
  height: 12,
  trunkDiameter: 0.5,
  crownDiameter: 7,
  crown: "round",
};

describe("buildTree", () => {
  it.each(["round", "conical"] as const)("makes a %s tree as one valid solid", (crown) => {
    const made = buildTree({ ...tree, crown });
    if (!made.ok) throw new Error(made.problems.join());
    expect(made.feature.className).toBe("veg:SolitaryVegetationObject");
    expectValidSolid(made.feature);
    const zs = made.feature.geometries[0]?.geometry.polygons.flatMap((p) =>
      p.exterior.map((v) => v[2]),
    );
    expect(Math.min(...(zs ?? []))).toBeCloseTo(at[2]);
    expect(Math.max(...(zs ?? []))).toBeCloseTo(at[2] + 12);
  });

  it("refuses a crown no wider than the trunk, and sizes too small", () => {
    expect(buildTree({ ...tree, crownDiameter: 0.5 })).toEqual({
      ok: false,
      problems: ["The crown must be wider than the trunk."],
    });
    expect(buildTree({ ...tree, trunkDiameter: 0 })).toMatchObject({
      ok: false,
      problems: [`The trunk diameter must be at least ${MIN_SIZE} m.`],
    });
    expect(buildTree({ ...tree, height: 0.5 })).toMatchObject({ ok: false });
  });

  it("records the sizes it was made with as the tree's attributes", () => {
    const m = (value: number) => ({ type: "core:Measure", value, qualifiers: { uom: "m" } });
    expect(treeAttributes(tree)).toEqual([
      ["veg:height", m(12)],
      ["veg:trunkDiameter", m(0.5)],
      ["veg:crownDiameter", m(7)],
    ]);
  });
});

describe("buildObject", () => {
  it("makes a turned box as one valid solid of the right volume", () => {
    const made = buildObject({
      objectid: "b1",
      className: "frn:CityFurniture",
      at,
      shape: { kind: "box", width: 1.8, depth: 0.6, height: 0.45, rotation: 30 },
    });
    if (!made.ok) throw new Error(made.problems.join());
    expect(expectValidSolid(made.feature).volume).toBeCloseTo(1.8 * 0.6 * 0.45, 6);
  });

  it("makes a post as one valid solid", () => {
    const made = buildObject({
      objectid: "p1",
      className: "gen:GenericOccupiedSpace",
      at,
      shape: { kind: "post", diameter: 0.15, height: 4.5 },
    });
    if (!made.ok) throw new Error(made.problems.join());
    expect(made.feature.className).toBe("gen:GenericOccupiedSpace");
    expectValidSolid(made.feature);
  });

  it("says which sizes are missing", () => {
    expect(
      buildObject({
        objectid: "b1",
        className: "frn:CityFurniture",
        at,
        shape: { kind: "box", width: Number.NaN, depth: 0.6, height: 0.45, rotation: 0 },
      }),
    ).toEqual({ ok: false, problems: [`The width must be at least ${MIN_SIZE} m.`] });
  });
});

describe("presets", () => {
  it("every preset makes a valid solid", () => {
    for (const preset of TREE_PRESETS) {
      const made = buildTree({ objectid: "t", at, ...preset.tree });
      expect(made.ok, preset.name).toBe(true);
    }
    for (const className of OBJECT_CLASSES) {
      for (const preset of OBJECT_PRESETS[className]) {
        const made = buildObject({ objectid: "o", className, at, shape: preset.shape });
        if (!made.ok) throw new Error(`${preset.name}: ${made.problems.join()}`);
        expectValidSolid(made.feature);
      }
    }
  });
});
