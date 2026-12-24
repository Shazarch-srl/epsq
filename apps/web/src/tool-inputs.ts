/**
 * What the tools that make features record as their inputs in a `create-feature` operation
 * (ADR-0012, the generator), and how to read them back so a new feature can be reshaped
 * with the tool that made it.
 */

import {
  ADD_BUILDING_PARTS,
  type CreateFeatureParams,
  FOOTPRINT_IMPORT,
  lastCreation,
  type NewFeature,
  type Operation,
  parseOperation,
} from "@epsq/core";
import {
  BUILDING_PARTS,
  type ObjectShape,
  type Roof,
  type TreeInput,
  toCentimetre,
  type Vec2,
} from "@epsq/geometry";

export type RoofType = "flat" | "shed" | "gable" | "hip";

/** A roof as the tools that reshape a building type it. */
export type RoofShape = Pick<Shape, "roof" | "eaves" | "ridge" | "ridgeAcross" | "slopeReversed">;

/** The way a roof runs when nobody has turned it. */
export const UNTURNED = { ridgeAcross: false, slopeReversed: false } as const;

/** Which way the roof runs, as recorded: only the turns its type has, and only when made. */
export function roofDirection(shape: Pick<Shape, "roof" | "ridgeAcross" | "slopeReversed">) {
  return {
    ...((shape.roof === "gable" || shape.roof === "shed") && shape.ridgeAcross
      ? { ridgeAcross: true }
      : {}),
    ...(shape.roof === "shed" && shape.slopeReversed ? { slopeReversed: true } : {}),
  };
}

/** What a change of a tool's fields changes, for its undo: the same fields are one step. */
export const changeOf = (patch: Partial<Shape>) => Object.keys(patch).join(" ");

/** The inputs a reshaping tool records for a roof: its type, heights and direction. */
export const roofInputs = (shape: RoofShape) => ({
  roof: shape.roof,
  eaves: Number(shape.eaves),
  ...(shape.roof === "flat" ? {} : { ridge: Number(shape.ridge) }),
  ...roofDirection(shape),
});

/** The roof the fields describe, for the kernel; a blank field reads as no number. */
export function roofOf(
  shape: Pick<Shape, "roof" | "ridge" | "ridgeAcross" | "slopeReversed">,
): Roof {
  const ridgeHeight = num(shape.ridge);
  if (shape.roof === "flat") return { type: "flat" };
  if (shape.roof === "hip") return { type: shape.roof, ridgeHeight };
  return { type: shape.roof, ridgeHeight, ...roofDirection(shape) };
}

/**
 * What is being made: a building or a flat area from an outline, or a tree or another object
 * at a point.
 */
export type Kind = "building" | "area" | "tree" | "object";

/** Tools that place their feature at one point rather than drawing an outline. */
export const isPointKind = (kind: Kind) => kind === "tree" || kind === "object";

/** The tool's fields, as typed: text in metres (or degrees), so a field can be blank. */
export interface Shape {
  readonly lod: 1 | 2;
  /** The level of detail of an area, among those its class has. */
  readonly areaLod: 0 | 1 | 2 | 3;
  readonly roof: RoofType;
  /** The roof axis runs across the footprint instead of along it. */
  readonly ridgeAcross: boolean;
  /** A shed roof slopes the other way. */
  readonly slopeReversed: boolean;
  /** Height of the ground under the feature. */
  readonly base: string;
  readonly eaves: string;
  readonly ridge: string;
  /** Overall height of a tree or an object, above the ground. */
  readonly height: string;
  readonly trunk: string;
  readonly crown: string;
  readonly crownForm: TreeInput["crown"];
  readonly form: ObjectShape["kind"];
  readonly width: string;
  readonly depth: string;
  readonly diameter: string;
  readonly rotation: string;
}

export type Generator = NonNullable<CreateFeatureParams["generator"]>;

export const TOOL: Readonly<Record<Kind, { tool: string; version: string }>> = {
  building: { tool: "epsq-web building tool", version: "1" },
  area: { tool: "epsq-web area tool", version: "1" },
  tree: { tool: "epsq-web tree tool", version: "1" },
  object: { tool: "epsq-web object tool", version: "1" },
};

export const DEFAULT_SHAPE: Shape = {
  lod: 2,
  areaLod: 1,
  roof: "gable",
  ...UNTURNED,
  base: "",
  eaves: "6",
  ridge: "9",
  height: "2",
  trunk: "0.4",
  crown: "6",
  crownForm: "round",
  form: "box",
  width: "2",
  depth: "2",
  diameter: "0.5",
  rotation: "0",
};

/** The fields a tree's sizes fill. */
export const treeFields = (t: Omit<TreeInput, "objectid" | "at">): Partial<Shape> => ({
  height: String(t.height),
  trunk: String(t.trunkDiameter),
  crown: String(t.crownDiameter),
  crownForm: t.crown,
});

/** The fields an object's shape fills. */
export const objectFields = (shape: ObjectShape): Partial<Shape> =>
  shape.kind === "box"
    ? {
        form: "box",
        width: String(shape.width),
        depth: String(shape.depth),
        height: String(shape.height),
        rotation: String(shape.rotation),
      }
    : { form: "post", diameter: String(shape.diameter), height: String(shape.height) };

/** A blank field reads as no number, so the tool says what is missing. */
const num = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));

/** The tree the fields describe. */
export const treeOf = (shape: Shape): Omit<TreeInput, "objectid" | "at"> => ({
  height: num(shape.height),
  trunkDiameter: num(shape.trunk),
  crownDiameter: num(shape.crown),
  crown: shape.crownForm,
});

/** The object shape the fields describe. */
export const objectShapeOf = (shape: Shape): ObjectShape =>
  shape.form === "box"
    ? {
        kind: "box",
        width: num(shape.width),
        depth: num(shape.depth),
        height: num(shape.height),
        rotation: num(shape.rotation),
      }
    : { kind: "post", diameter: num(shape.diameter), height: num(shape.height) };

/** The generator recorded for a feature made from `points` (database CRS) and `shape`. */
export function toolInputs(kind: Kind, points: readonly Vec2[], shape: Shape): Generator {
  const base = Number(shape.base);
  const [x, y] = points[0] ?? [0, 0];
  const inputs =
    kind === "tree"
      ? { at: [x, y, base], ...treeOf(shape) }
      : kind === "object"
        ? { at: [x, y, base], shape: objectShapeOf(shape) }
        : kind === "area"
          ? { outline: points, height: base, lod: shape.areaLod }
          : {
              footprint: points,
              baseHeight: base,
              eavesHeight: Number(shape.eaves),
              ...(shape.roof === "flat" ? {} : { ridgeHeight: Number(shape.ridge) }),
              roof: shape.roof,
              ...roofDirection(shape),
              lod: shape.lod,
            };
  return { ...TOOL[kind], inputs };
}

export interface ToolInputs {
  readonly kind: Kind;
  /** The outline, or the one point a tree or an object stands at. */
  readonly points: readonly Vec2[];
  readonly shape: Shape;
}

/**
 * The tool, points and fields a feature was made with; undefined when another tool (a mesh
 * import, an agent) made it, or its inputs are not what this tool records.
 */
export function readToolInputs(generator: Generator | undefined): ToolInputs | undefined {
  // Imported footprints record the building tool's inputs, so the tool reshapes them too.
  const kind =
    generator?.tool === FOOTPRINT_IMPORT.tool
      ? "building"
      : (Object.keys(TOOL) as Kind[]).find((k) => TOOL[k].tool === generator?.tool);
  if (generator === undefined || kind === undefined) return undefined;
  const inputs = generator.inputs;
  if (kind === "tree" || kind === "object") {
    if (!isNumbers(inputs.at, 3)) return undefined;
    const [x = 0, y = 0, z = 0] = inputs.at;
    const points: Vec2[] = [[x, y]];
    const base = String(z);
    if (kind === "object") {
      const shape = readObjectShape(inputs.shape);
      if (shape === undefined) return undefined;
      return { kind, points, shape: { ...DEFAULT_SHAPE, ...objectFields(shape), base } };
    }
    const { height, trunkDiameter, crownDiameter, crown } = inputs;
    if (
      typeof height !== "number" ||
      typeof trunkDiameter !== "number" ||
      typeof crownDiameter !== "number" ||
      (crown !== "round" && crown !== "conical")
    ) {
      return undefined;
    }
    const fields = treeFields({ height, trunkDiameter, crownDiameter, crown });
    return { kind, points, shape: { ...DEFAULT_SHAPE, ...fields, base } };
  }
  const points = plan(kind === "area" ? inputs.outline : inputs.footprint);
  // The tool draws no courtyards: reshaping would fill them in.
  if (points === undefined || inputs.courtyards !== undefined) return undefined;
  if (kind === "area") {
    const { height, lod } = inputs;
    if (typeof height !== "number" || (lod !== 0 && lod !== 1 && lod !== 2 && lod !== 3)) {
      return undefined;
    }
    return { kind, points, shape: { ...DEFAULT_SHAPE, base: String(height), areaLod: lod } };
  }
  const { baseHeight, eavesHeight, ridgeHeight, ridgeAcross, slopeReversed, roof, lod } = inputs;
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
      ridgeAcross: ridgeAcross === true,
      slopeReversed: slopeReversed === true,
      base: String(baseHeight),
      eaves: String(eavesHeight),
      ...(typeof ridgeHeight === "number" ? { ridge: String(ridgeHeight) } : {}),
    },
  };
}

/** Restore the last part in a new draft building and the raw parts it joins. */
export function readBuildingAssemblyInputs(generator: Generator | undefined) {
  if (
    generator?.tool !== ADD_BUILDING_PARTS.tool ||
    generator.version !== ADD_BUILDING_PARTS.version
  )
    return undefined;
  const { lastPartId, precedingParts, virtual } = generator.inputs;
  if (
    typeof lastPartId !== "string" ||
    typeof virtual !== "boolean" ||
    !Array.isArray(precedingParts) ||
    precedingParts.length === 0
  )
    return undefined;
  const read = readToolInputs({ ...TOOL.building, inputs: generator.inputs });
  if (read?.kind !== "building" || read.shape.lod !== 2) return undefined;
  const parts: NewFeature[] = [];
  for (const feature of precedingParts as unknown[]) {
    const operation = parseOperation("create-feature", { feature });
    if (
      !operation.ok ||
      operation.value.name !== "create-feature" ||
      operation.value.params.feature.className !== BUILDING_PARTS.part
    )
      return undefined;
    parts.push(operation.value.params.feature);
  }
  return { read, parts, virtual, lastPartId };
}

/** How the last `create-feature` of a feature says it was made, if it says so. */
export function generatorOf(
  operations: readonly Pick<Operation, "name" | "params">[],
  objectid: string,
): Generator | undefined {
  return lastCreation(operations, objectid)?.generator;
}

const isNumbers = (value: unknown, length: number): value is number[] =>
  Array.isArray(value) && value.length === length && value.every((n) => typeof n === "number");

/** Plan points, when `value` is a list of at least three (x, y) pairs. */
function plan(value: unknown): Vec2[] | undefined {
  if (!Array.isArray(value) || value.length < 3) return undefined;
  const points = value.filter((p): p is Vec2 => isNumbers(p, 2));
  return points.length === value.length ? points : undefined;
}

function readObjectShape(value: unknown): ObjectShape | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Record<string, unknown>;
  const n = (key: string) => (typeof v[key] === "number" ? (v[key] as number) : undefined);
  const [width, depth, height, rotation, diameter] = [
    "width",
    "depth",
    "height",
    "rotation",
    "diameter",
  ].map(n);
  if (height === undefined) return undefined;
  if (v.kind === "box" && width !== undefined && depth !== undefined && rotation !== undefined) {
    return { kind: "box", width, depth, height, rotation };
  }
  if (v.kind === "post" && diameter !== undefined) return { kind: "post", diameter, height };
  return undefined;
}

/** A length as a tool's field shows it: metres, to the centimetre. */
export const metresText = (value: number) => toCentimetre(value).toString();

/** What a tool was given, as rows of a sheet: term and value in words and units. */
export function shapeRows(made: ToolInputs): readonly (readonly [string, string])[] {
  const metres = (text: string) => `${Number(text).toFixed(2)} m`;
  const { shape } = made;
  const ground = ["Ground height", metres(shape.base)] as const;
  switch (made.kind) {
    case "area":
      return [
        ["Height", metres(shape.base)],
        ["Level of detail", `LoD ${shape.areaLod}`],
      ];
    case "tree":
      return [
        ["Crown", shape.crownForm === "round" ? "Round" : "Conical"],
        ["Height", metres(shape.height)],
        ["Crown diameter", metres(shape.crown)],
        ["Trunk diameter", metres(shape.trunk)],
        ground,
      ];
    case "object":
      return shape.form === "box"
        ? [
            ["Shape", "Box"],
            ["Size", `${shape.width} × ${shape.depth} × ${shape.height} m`],
            ["Turned", `${Number(shape.rotation)}°`],
            ground,
          ]
        : [
            ["Shape", "Post"],
            ["Diameter", metres(shape.diameter)],
            ["Height", metres(shape.height)],
            ground,
          ];
    case "building":
      return [
        ["Roof", shape.roof.charAt(0).toUpperCase() + shape.roof.slice(1)],
        ground,
        [shape.roof === "flat" ? "Height" : "Eaves", metres(shape.eaves)],
        ...(shape.roof === "flat" ? [] : [["Ridge", metres(shape.ridge)] as const]),
        ["Level of detail", `LoD ${shape.lod}`],
      ];
  }
}
