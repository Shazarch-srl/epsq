/**
 * What the building and area tools record as their inputs in a `create-feature` operation
 * (ADR-0012, the generator), and how to read them back so a new feature can be reshaped
 * with the tool that made it.
 */

import { type CreateFeatureParams, lastCreation, type Operation } from "@gromatica/core";
import type { Vec2 } from "@gromatica/geometry";

export type RoofType = "flat" | "shed" | "gable" | "hip";

/** What is being made: a building, or a flat area such as land use. */
export type Kind = "building" | "area";

/** The tool's fields, as typed. */
export interface Shape {
  readonly lod: 1 | 2;
  /** The level of detail of an area, among those its class has. */
  readonly areaLod: 1 | 2 | 3;
  readonly roof: RoofType;
  /** Text as typed, in metres: ground height, eaves and ridge above the ground. */
  readonly base: string;
  readonly eaves: string;
  readonly ridge: string;
}

export type Generator = NonNullable<CreateFeatureParams["generator"]>;

export const TOOL: Readonly<Record<Kind, { tool: string; version: string }>> = {
  building: { tool: "gromatica-web building tool", version: "1" },
  area: { tool: "gromatica-web area tool", version: "1" },
};

export const DEFAULT_SHAPE: Shape = {
  lod: 2,
  areaLod: 1,
  roof: "gable",
  base: "",
  eaves: "6",
  ridge: "9",
};

/** The generator recorded for a feature made from `points` (database CRS) and `shape`. */
export function toolInputs(kind: Kind, points: readonly Vec2[], shape: Shape): Generator {
  return {
    ...TOOL[kind],
    inputs:
      kind === "area"
        ? { outline: points, height: Number(shape.base), lod: shape.areaLod }
        : {
            footprint: points,
            baseHeight: Number(shape.base),
            eavesHeight: Number(shape.eaves),
            ...(shape.roof === "flat" ? {} : { ridgeHeight: Number(shape.ridge) }),
            roof: shape.roof,
            lod: shape.lod,
          },
  };
}

/**
 * The tool, outline and fields a feature was made with; undefined when another tool (an
 * import, an agent) made it, or its inputs are not what this tool records.
 */
export function readToolInputs(
  generator: Generator | undefined,
): { readonly kind: Kind; readonly points: readonly Vec2[]; readonly shape: Shape } | undefined {
  const kind = (Object.keys(TOOL) as Kind[]).find((k) => TOOL[k].tool === generator?.tool);
  if (generator === undefined || kind === undefined) return undefined;
  const inputs = generator.inputs;
  const points = plan(kind === "area" ? inputs.outline : inputs.footprint);
  if (points === undefined) return undefined;
  if (kind === "area") {
    const { height, lod } = inputs;
    if (typeof height !== "number" || (lod !== 1 && lod !== 2 && lod !== 3)) return undefined;
    return { kind, points, shape: { ...DEFAULT_SHAPE, base: String(height), areaLod: lod } };
  }
  const { baseHeight, eavesHeight, ridgeHeight, roof, lod } = inputs;
  if (
    typeof baseHeight !== "number" ||
    typeof eavesHeight !== "number" ||
    (lod !== 1 && lod !== 2) ||
    (roof !== "flat" && roof !== "shed" && roof !== "gable" && roof !== "hip")
  ) {
    return undefined;
  }
  return {
    kind,
    points,
    shape: {
      ...DEFAULT_SHAPE,
      lod,
      roof,
      base: String(baseHeight),
      eaves: String(eavesHeight),
      ...(typeof ridgeHeight === "number" ? { ridge: String(ridgeHeight) } : {}),
    },
  };
}

/** How the last `create-feature` of a feature says it was made, if it says so. */
export function generatorOf(
  operations: readonly Pick<Operation, "name" | "params">[],
  objectid: string,
): Generator | undefined {
  return lastCreation(operations, objectid)?.generator;
}

/** Plan points, when `value` is a list of at least three (x, y) pairs. */
function plan(value: unknown): Vec2[] | undefined {
  if (!Array.isArray(value) || value.length < 3) return undefined;
  const points = value.filter(
    (p): p is Vec2 => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number"),
  );
  return points.length === value.length ? points : undefined;
}

/** What a tool was given, as rows of a sheet: term and value in words and units. */
export function shapeRows(
  made: NonNullable<ReturnType<typeof readToolInputs>>,
): readonly (readonly [string, string])[] {
  const metres = (text: string) => `${Number(text).toFixed(2)} m`;
  const { shape } = made;
  if (made.kind === "area") {
    return [
      ["Height", metres(shape.base)],
      ["Level of detail", `LoD ${shape.areaLod}`],
    ];
  }
  return [
    ["Roof", shape.roof.charAt(0).toUpperCase() + shape.roof.slice(1)],
    ["Ground height", metres(shape.base)],
    [shape.roof === "flat" ? "Height" : "Eaves", metres(shape.eaves)],
    ...(shape.roof === "flat" ? [] : [["Ridge", metres(shape.ridge)] as const]),
    ["Level of detail", `LoD ${shape.lod}`],
  ];
}
