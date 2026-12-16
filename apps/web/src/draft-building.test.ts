import { ADD_BUILDING_PARTS, type NewFeature } from "@epsq/core";
import { assembleBuilding, BUILDING_CLASS, toFootprint, type Vec2 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { buildFeature } from "./build-feature.ts";
import { asFirstPart, draftBuildingParts, draftRoot } from "./draft-building.ts";
import { makerOf } from "./makers.ts";
import { DEFAULT_SHAPE, type Generator, type Shape, toolInputs } from "./tool-inputs.ts";

const shape: Shape = { ...DEFAULT_SHAPE, roof: "flat", base: "34", eaves: "8" };
const west: Vec2[] = [
  [0, 0],
  [10, 0],
  [10, 8],
  [0, 8],
];
const east: Vec2[] = [
  [10, 0],
  [20, 0],
  [20, 8],
  [10, 8],
];

/** What the building tool makes of a footprint, as a whole building or as a part. */
function draw(objectid: string, points: Vec2[], part: boolean, fields = shape): NewFeature {
  const maker = makerOf("building", BUILDING_CLASS);
  const footprint = toFootprint(points);
  if (maker === undefined || !footprint.ok) throw new Error("The fixture does not draw");
  const built = buildFeature(maker, objectid, [], footprint.footprint, fields, part);
  if (built?.ok !== true) throw new Error("The fixture does not build");
  return built.feature;
}

const create = (feature: NewFeature, generator?: Generator) => ({
  name: "create-feature",
  params: generator === undefined ? { feature } : { feature, generator },
});

/** A building drawn in two parts, recorded as the editor records it. */
function twoParts() {
  const first = asFirstPart(draw("house", west, false));
  const last = draw("house-east", east, true);
  const assembled = assembleBuilding("house", [], [first, last], false);
  if (!assembled.ok) throw new Error("The fixture does not assemble");
  const inputs = {
    ...toolInputs("building", east, shape).inputs,
    virtual: false,
    lastPartId: last.objectid,
    precedingParts: [first],
  };
  const operations = [create(assembled.feature, { ...ADD_BUILDING_PARTS, inputs })];
  return { operations, building: assembled.feature, first, last };
}

describe("draftRoot", () => {
  it("finds a building of the change set by its own objectid", () => {
    const house = draw("house", west, false);
    expect(draftRoot([create(house)], "house")).toEqual(house);
  });

  it("finds the building a selected part belongs to", () => {
    const { operations, building } = twoParts();
    expect(draftRoot(operations, "house-east")).toEqual(building);
  });

  it("finds nothing for a feature the change set does not create", () => {
    expect(draftRoot([create(draw("house", west, false))], "elsewhere")).toBeUndefined();
  });
});

describe("draftBuildingParts", () => {
  it("makes a building drawn as one solid its own first part", () => {
    const house = draw("house", west, false);
    const operations = [create(house, toolInputs("building", west, shape))];
    expect(draftBuildingParts(operations, house)).toEqual({
      ok: true,
      value: { root: "house", parts: [asFirstPart(house)], virtual: false },
    });
  });

  it("gives back every part of a building drawn in parts, the last one drawn again", () => {
    const { operations, building, first, last } = twoParts();
    expect(draftBuildingParts(operations, building)).toEqual({
      ok: true,
      value: { root: "house", parts: [first, last], virtual: false },
    });
  });

  it("gives parts that assemble again with one more", () => {
    const house = draw("house", west, false);
    const operations = [create(house, toolInputs("building", west, shape))];
    const opened = draftBuildingParts(operations, house);
    if (!opened.ok) throw new Error(opened.error);
    const next = draw(
      "house-north",
      west.map(([x, y]): Vec2 => [x, y + 8]),
      true,
    );
    expect(assembleBuilding("house", [], [...opened.value.parts, next], false).ok).toBe(true);
  });

  it("refuses a building drawn in LoD 1, as parts are drawn in LoD 2", () => {
    const block = { ...shape, lod: 1 as const };
    const house = draw("house", west, false, block);
    const operations = [create(house, toolInputs("building", west, block))];
    expect(draftBuildingParts(operations, house)).toEqual({
      ok: false,
      error: "Parts are drawn in LoD 2: reshape the building in LoD 2",
    });
  });

  it("refuses a building whose shape the building tool did not record", () => {
    const house = draw("house", west, false);
    expect(draftBuildingParts([create(house)], house)).toEqual({
      ok: false,
      error: "Only a building drawn in EPSq takes parts before it is committed: commit it first",
    });
  });
});
