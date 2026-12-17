import { FOOTPRINT_IMPORT } from "@epsq/core";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHAPE,
  generatorOf,
  readToolInputs,
  roofInputs,
  roofOf,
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

  it("reads back a gable's ridge turned across, and records it for gables only", () => {
    const gable: Shape = { ...DEFAULT_SHAPE, roof: "gable", ridgeAcross: true, base: "34" };
    expect(readToolInputs(toolInputs("building", square, gable))?.shape).toEqual(gable);
    const hip = toolInputs("building", square, { ...gable, roof: "hip" });
    expect(hip.inputs.ridgeAcross).toBeUndefined();
    expect(roofOf(gable)).toEqual({ type: "gable", ridgeHeight: 9, ridgeAcross: true });
    expect(roofOf({ ...gable, ridgeAcross: false })).toEqual({ type: "gable", ridgeHeight: 9 });
  });

  it("records and restores a turned shed roof", () => {
    const shed: Shape = { ...DEFAULT_SHAPE, roof: "shed", ridgeAcross: true, base: "0" };
    expect(readToolInputs(toolInputs("building", square, shed))?.shape).toEqual(shed);
    expect(roofOf(shed)).toEqual({ type: "shed", ridgeHeight: 9, ridgeAcross: true });
  });

  it("records and restores a shed roof sloping the other way", () => {
    const shed: Shape = { ...DEFAULT_SHAPE, roof: "shed", slopeReversed: true, base: "0" };
    expect(readToolInputs(toolInputs("building", square, shed))?.shape).toEqual(shed);
    expect(roofOf(shed)).toEqual({ type: "shed", ridgeHeight: 9, slopeReversed: true });
  });

  it("records a reversed slope for shed roofs only", () => {
    const gable: Shape = { ...DEFAULT_SHAPE, roof: "gable", slopeReversed: true, base: "0" };
    expect(toolInputs("building", square, gable).inputs.slopeReversed).toBeUndefined();
    expect(roofOf(gable)).toEqual({ type: "gable", ridgeHeight: 9 });
    expect(roofInputs(gable)).toEqual({ roof: "gable", eaves: 6, ridge: 9 });
    expect(roofInputs({ ...gable, roof: "shed" })).toEqual({
      roof: "shed",
      eaves: 6,
      ridge: 9,
      slopeReversed: true,
    });
  });

  it("keeps the default ridge for a flat roof, which records none", () => {
    const shape: Shape = { ...DEFAULT_SHAPE, lod: 1, roof: "flat", base: "30", eaves: "12" };
    expect(readToolInputs(toolInputs("building", square, shape))?.shape).toEqual(shape);
  });

  it("reads an imported footprint as the building tool's, to reshape it", () => {
    const generator = {
      ...FOOTPRINT_IMPORT,
      inputs: {
        footprint: square,
        baseHeight: 36,
        eavesHeight: 11.5,
        roof: "flat",
        lod: 1,
        file: "sha256:00",
        feature: 0,
      },
    };
    expect(readToolInputs(generator)).toEqual({
      kind: "building",
      points: square,
      shape: { ...DEFAULT_SHAPE, lod: 1, roof: "flat", base: "36", eaves: "11.5" },
    });
  });

  it("does not offer to reshape an imported footprint with courtyards", () => {
    const generator = {
      ...FOOTPRINT_IMPORT,
      inputs: {
        footprint: square,
        courtyards: [[...square].reverse()],
        baseHeight: 36,
        eavesHeight: 11.5,
        roof: "flat",
        lod: 1,
      },
    };
    expect(readToolInputs(generator)).toBeUndefined();
  });

  it("reads back what the area tool records", () => {
    const shape: Shape = { ...DEFAULT_SHAPE, base: "31.2", areaLod: 2 };
    expect(readToolInputs(toolInputs("area", square, shape))).toEqual({
      kind: "area",
      points: square,
      shape,
    });
  });

  it("reads back an area at LoD 0, the level spaces such as water have on the ground", () => {
    const shape: Shape = { ...DEFAULT_SHAPE, base: "12", areaLod: 0 };
    expect(readToolInputs(toolInputs("area", square, shape))?.shape).toEqual(shape);
  });

  it("reads back what the tree tool records, at the point it stands", () => {
    const shape: Shape = {
      ...DEFAULT_SHAPE,
      base: "30.5",
      height: "15",
      trunk: "0.4",
      crown: "5",
      crownForm: "conical",
    };
    const made = toolInputs("tree", [[5, 6]], shape);
    expect(made.inputs).toEqual({
      at: [5, 6, 30.5],
      height: 15,
      trunkDiameter: 0.4,
      crownDiameter: 5,
      crown: "conical",
    });
    expect(readToolInputs(made)).toEqual({ kind: "tree", points: [[5, 6]], shape });
  });

  it.each([
    { form: "box", width: "1.8", depth: "0.6", height: "0.45", rotation: "30" },
    { form: "post", diameter: "0.2", height: "6" },
  ] as const)("reads back what the object tool records: $form", (fields) => {
    const shape: Shape = { ...DEFAULT_SHAPE, base: "30", ...fields };
    expect(readToolInputs(toolInputs("object", [[5, 6]], shape))).toEqual({
      kind: "object",
      points: [[5, 6]],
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
    const tree = toolInputs("tree", [[0, 0]], { ...DEFAULT_SHAPE, base: "30" });
    expect(readToolInputs({ ...tree, inputs: { ...tree.inputs, at: [0, 0] } })).toBeUndefined();
    const object = toolInputs("object", [[0, 0]], { ...DEFAULT_SHAPE, base: "30" });
    expect(
      readToolInputs({ ...object, inputs: { ...object.inputs, shape: { kind: "cone" } } }),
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
