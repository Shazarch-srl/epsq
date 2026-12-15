/**
 * New features other than buildings a model proposes, built by the kernel like the editor's
 * creation tools (ADR-0006): flat areas (land use, plant cover, water, squares, roads), trees,
 * and city furniture or other objects standing at a point.
 */
import { err, ok, type Result } from "@epsq/core";
import {
  AREA_CLASSES,
  type AreaClass,
  type Built,
  buildArea,
  buildObject,
  buildTree,
  OBJECT_CLASSES,
  type ObjectClass,
  type ObjectShape,
  TREE_CLASS,
  toFootprint,
  treeAttributes,
  type Vec3,
} from "@epsq/geometry";
import { isRecord, text } from "../tool.ts";
import {
  generatorOf,
  POINT_SCHEMA,
  type Proposal,
  type ProposalDeps,
  type ProposalKind,
  points,
} from "./kind.ts";

const AT = {
  at: { ...POINT_SCHEMA, description: "Where it stands, [x, y] in the database CRS." },
  baseHeight: { type: "number", description: "Ground elevation there, metres." },
};

/** `areas`: flat areas from an outline. */
export const AREAS: ProposalKind = {
  key: "areas",
  schema: {
    type: "array",
    description: `New flat areas from an outline: ${AREA_CLASSES.join(", ")}.`,
    items: {
      type: "object",
      required: ["class", "outline", "height"],
      properties: {
        class: { enum: [...AREA_CLASSES] },
        objectid: { type: "string" },
        outline: {
          type: "array",
          description: "Corners [x, y] in the database CRS, not closed.",
          items: POINT_SCHEMA,
        },
        height: { type: "number", description: "Elevation of the area, metres." },
        lod: { enum: [0, 1, 2, 3], description: "Level of detail; 1 when not given." },
      },
    },
  },
  async propose(item, deps) {
    const className = AREA_CLASSES.find((c) => c === item.class);
    if (className === undefined) return err(`class is one of ${AREA_CLASSES.join(", ")}.`);
    const corners = points(item.outline);
    if (corners === undefined) return err("outline lists corners as [x, y].");
    const outline = toFootprint(corners);
    if (!outline.ok) return err(outline.problems.map((p) => p.message).join(" "));
    const lod = item.lod === undefined ? 1 : item.lod;
    if (lod !== 0 && lod !== 1 && lod !== 2 && lod !== 3) return err("lod is 0, 1, 2 or 3.");
    const built = buildArea({
      objectid: objectidOf(item, deps),
      className: className satisfies AreaClass,
      outline: outline.footprint,
      height: Number(item.height),
      lod,
    });
    return built.ok ? ok([created(built.feature, item)]) : err(built.problem);
  },
};

/** `trees`: solitary trees, a trunk and a crown, with their sizes as attributes. */
export const TREES: ProposalKind = {
  key: "trees",
  schema: {
    type: "array",
    description:
      `New trees (${TREE_CLASS}) standing at a point; their height, trunk and crown ` +
      "diameter are also set as their attributes.",
    items: {
      type: "object",
      required: ["at", "baseHeight", "height", "trunkDiameter", "crownDiameter"],
      properties: {
        objectid: { type: "string" },
        ...AT,
        height: { type: "number", description: "Ground to the top of the crown, metres." },
        trunkDiameter: { type: "number" },
        crownDiameter: { type: "number" },
        crown: {
          enum: ["round", "conical"],
          description: "Conical for conifers; round when not given.",
        },
      },
    },
  },
  async propose(item, deps) {
    const at = standing(item);
    if (!at.ok) return at;
    const tree = {
      objectid: objectidOf(item, deps),
      at: at.value,
      height: Number(item.height),
      trunkDiameter: Number(item.trunkDiameter),
      crownDiameter: Number(item.crownDiameter),
      crown: item.crown === "conical" ? ("conical" as const) : ("round" as const),
    };
    const built = buildTree(tree);
    if (!built.ok) return err(built.problems.join(" "));
    // Its sizes are also its attributes, as the editor's tree tool sets them.
    const attributes = treeAttributes(tree).map(([property, value]) => ({
      name: "set-property",
      params: { objectids: [tree.objectid], property, values: [value] },
    }));
    return ok([created(built.feature, item), ...attributes]);
  },
};

/** `objects`: city furniture or other objects, a box or a post standing at a point. */
export const OBJECTS: ProposalKind = {
  key: "objects",
  schema: {
    type: "array",
    description:
      `New objects standing at a point (${OBJECT_CLASSES.join(", ")}): a box of width, ` +
      "depth and height turned by rotation, or a post of diameter and height.",
    items: {
      type: "object",
      required: ["class", "at", "baseHeight", "shape"],
      properties: {
        class: { enum: [...OBJECT_CLASSES] },
        objectid: { type: "string" },
        ...AT,
        shape: {
          type: "object",
          required: ["kind", "height"],
          properties: {
            kind: { enum: ["box", "post"] },
            width: { type: "number" },
            depth: { type: "number" },
            height: { type: "number" },
            rotation: { type: "number", description: "Degrees counter-clockwise from east." },
            diameter: { type: "number" },
          },
        },
      },
    },
  },
  async propose(item, deps) {
    const className = OBJECT_CLASSES.find((c) => c === item.class);
    if (className === undefined) return err(`class is one of ${OBJECT_CLASSES.join(", ")}.`);
    const at = standing(item);
    if (!at.ok) return at;
    const shape = objectShape(item.shape);
    if (!shape.ok) return shape;
    const built: Built = buildObject({
      objectid: objectidOf(item, deps),
      className: className satisfies ObjectClass,
      at: at.value,
      shape: shape.value,
    });
    return built.ok ? ok([created(built.feature, item)]) : err(built.problems.join(" "));
  },
};

/** The objectid the model gave, or a new one. */
const objectidOf = (item: Readonly<Record<string, unknown>>, deps: ProposalDeps) =>
  text(item.objectid) || `epsq-${deps.newId()}`;

/** A created feature with how the proposal made it. */
const created = (feature: unknown, item: unknown): Proposal => ({
  name: "create-feature",
  params: { feature, generator: generatorOf(item) },
});

/** Where a tree or an object stands: its point and the ground elevation there. */
function standing(item: Readonly<Record<string, unknown>>): Result<Vec3, string> {
  const [at] = points([item.at]) ?? [];
  const base = Number(item.baseHeight);
  if (at === undefined) return err("at is a point [x, y].");
  if (!Number.isFinite(base)) return err("baseHeight is the ground elevation in metres.");
  return ok([at[0], at[1], base]);
}

/** A box or a post as the model describes it. */
function objectShape(value: unknown): Result<ObjectShape, string> {
  const s = isRecord(value) ? value : {};
  if (s.kind === "box") {
    return ok({
      kind: "box",
      width: Number(s.width),
      depth: Number(s.depth),
      height: Number(s.height),
      rotation: s.rotation === undefined ? 0 : Number(s.rotation),
    });
  }
  if (s.kind === "post") {
    return ok({ kind: "post", diameter: Number(s.diameter), height: Number(s.height) });
  }
  return err("shape.kind is box or post.");
}
