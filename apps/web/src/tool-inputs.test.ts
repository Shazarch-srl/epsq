import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHAPE,
  generatorOf,
  readToolInputs,
  type Shape,
  toolInputs,
} from "./tool-inputs.ts";

const square = [
  [0, 0],
  [10, 0],
  [10, 8],
  [0, 8],
] as const;

describe("readToolInputs", () => {
  it("reads back what the building tool records", () => {
    const shape: Shape = { ...DEFAULT_SHAPE, roof: "hip", base: "34.5", eaves: "7", ridge: "11" };
    expect(readToolInputs(toolInputs("building", square, shape))).toEqual({
      kind: "building",
      points: square,
      shape,
    });
  });

  it("keeps the default ridge for a flat roof, which records none", () => {
    const shape: Shape = { ...DEFAULT_SHAPE, lod: 1, roof: "flat", base: "30", eaves: "12" };
    expect(readToolInputs(toolInputs("building", square, shape))?.shape).toEqual(shape);
  });

  it("reads back what the area tool records", () => {
    const shape: Shape = { ...DEFAULT_SHAPE, base: "31.2", areaLod: 2 };
    expect(readToolInputs(toolInputs("area", square, shape))).toEqual({
      kind: "area",
      points: square,
      shape,
    });
  });

  it("does not read inputs of another tool, or inputs it does not recognise", () => {
    expect(readToolInputs(undefined)).toBeUndefined();
    expect(readToolInputs({ tool: "citygml import", version: "1", inputs: {} })).toBeUndefined();
    const made = toolInputs("building", square, { ...DEFAULT_SHAPE, base: "30" });
    expect(readToolInputs({ ...made, inputs: { ...made.inputs, roof: "dome" } })).toBeUndefined();
    expect(
      readToolInputs({ ...made, inputs: { ...made.inputs, footprint: [[0, 0], [1]] } }),
    ).toBeUndefined();
  });
});

describe("generatorOf", () => {
  const feature = (objectid: string) => ({
    objectid,
    className: "con:Thing",
    geometries: [],
    children: [],
  });
  const made = (objectid: string, base: string) => ({
    name: "create-feature",
    params: {
      feature: feature(objectid),
      generator: toolInputs("area", square, { ...DEFAULT_SHAPE, base }),
    },
  });

  it("finds the inputs of the last creation of a feature, as a reshape replaces it", () => {
    const operations = [made("a", "1"), made("b", "2"), made("a", "3")];
    expect(readToolInputs(generatorOf(operations, "a"))?.shape.base).toBe("3");
    expect(readToolInputs(generatorOf(operations, "b"))?.shape.base).toBe("2");
  });

  it("finds nothing for a feature made without a generator, or not made at all", () => {
    const operations = [{ name: "create-feature", params: { feature: feature("a") } }];
    expect(generatorOf(operations, "a")).toBeUndefined();
    expect(generatorOf(operations, "z")).toBeUndefined();
  });
});
