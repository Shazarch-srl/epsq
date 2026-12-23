import { buildBuilding, type NewFeature, toFootprint, type Vec2 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { draggedHeight, type HeightGrip, roofGrips } from "./grips.ts";

const outline: Vec2[] = [
  [100, 200],
  [112, 200],
  [112, 208],
  [100, 208],
];

function gable(eaves: number, ridge: number): NewFeature {
  const checked = toFootprint(outline);
  if (!checked.ok) throw new Error("the test's footprint is valid");
  const made = buildBuilding({
    objectid: "b",
    footprint: checked.footprint,
    baseHeight: 30,
    eavesHeight: eaves,
    roof: { type: "gable", ridgeHeight: ridge },
    lod: 2,
  });
  if (!made.ok) throw new Error("the test's building is valid");
  return made.feature;
}

const set: string[] = [];
const roof = (patch: Partial<Parameters<typeof roofGrips>[0]>) =>
  roofGrips({
    shape: { roof: "gable", eaves: "6", ridge: "9" },
    base: 30,
    built: gable(6, 9),
    middle: [106, 204],
    set: (change) => set.push(JSON.stringify(change)),
    ...patch,
  });

describe("roofGrips", () => {
  it("stand on the eaves and the ridge of the shape as built", () => {
    const [ridge, eaves] = roof({});
    expect(eaves).toMatchObject({ name: "Eaves height", value: 6, field: "metres-eaves-height" });
    expect(eaves?.at[2]).toBe(36);
    expect(ridge?.at).toEqual([106, 204, 39]);
  });

  it("give a flat roof one height", () => {
    const grips = roof({ shape: { roof: "flat", eaves: "6", ridge: "9" }, built: undefined });
    expect(grips.map((g) => [g.name, g.at])).toEqual([["Height", [106, 204, 36]]]);
  });

  it("have nothing to hold while a height is not a number", () => {
    expect(roof({ shape: { roof: "gable", eaves: "", ridge: "9" } })).toEqual([]);
  });

  it("set the field of the height they drag", () => {
    roof({})[0]?.set("9.5");
    expect(set.at(-1)).toBe('{"ridge":"9.5"}');
  });
});

describe("draggedHeight", () => {
  const [ridge, eaves] = roof({}) as [HeightGrip, HeightGrip];

  it("is what the field would say, to the centimetre", () => {
    expect(draggedHeight(eaves, 6.4567)).toBe("6.46");
  });

  it("keeps the eaves under the ridge and above the ground, so the roof stays valid", () => {
    expect(draggedHeight(eaves, 12)).toBe("8.9");
    expect(draggedHeight(eaves, -3)).toBe("0.1");
    expect(draggedHeight(ridge, 2)).toBe("6.1");
  });
});
