/**
 * Current parts or buildings a model proposes to reshape, keeping their objectid, by the
 * editor's own tools: a roof corrected (ADR-0017), a split along a cut and a merge
 * (ADR-0018), surfaces given another class.
 */
import { err, ok } from "@epsq/core";
import { SURFACE_CLASSES } from "@epsq/geometry";
import {
  type Proposed,
  proposedMerge,
  proposedRoof,
  proposedSplit,
  proposedSurfaceClasses,
} from "../reshaping.ts";
import { JOIN_SCHEMA, POINT_SCHEMA, type ProposalKind, ROOF_PROPERTIES } from "./kind.ts";

/** A reshape's single operation as a kind's answer. */
const one = (proposed: Proposed) => (proposed.ok ? ok([proposed.operation]) : err(proposed.error));

/** A roof for one piece of a split. */
const roofOf = (description: string) => ({
  type: "object",
  description,
  required: ["roof", "eavesHeight"],
  properties: ROOF_PROPERTIES,
});

/** `roofs`: a current part's or building's roof corrected. */
export const ROOFS: ProposalKind = {
  key: "roofs",
  schema: {
    type: "array",
    description: "Correct a current part's or building's roof; walls and ground keep theirs.",
    items: {
      type: "object",
      required: ["objectid", "roof", "eavesHeight"],
      properties: {
        objectid: { type: "string" },
        joinCloseCorners: JOIN_SCHEMA,
        ...ROOF_PROPERTIES,
      },
    },
  },
  propose: async (item, deps) => one(await proposedRoof(deps, item)),
};

/** `splits`: a current part, or a building without parts, in two along a cut. */
export const SPLITS: ProposalKind = {
  key: "splits",
  schema: {
    type: "array",
    description:
      "Split a current part, or a building without parts, in two along a straight cut " +
      "crossing its footprint twice. The larger piece keeps the objectid unless " +
      "continuing says otherwise; the other is new, with the same attributes except " +
      "external references.",
    items: {
      type: "object",
      required: ["objectid", "cut", "left", "right"],
      properties: {
        objectid: { type: "string" },
        cut: {
          type: "array",
          description: "Two points [x, y] in the database CRS, outside the footprint.",
          items: POINT_SCHEMA,
          minItems: 2,
          maxItems: 2,
        },
        left: roofOf("The piece left of the cut, walking from its first point."),
        right: roofOf("The piece right of the cut."),
        continuing: { enum: ["left", "right"] },
        joinCloseCorners: JOIN_SCHEMA,
      },
    },
  },
  propose: async (item, deps) => one(await proposedSplit(deps, item)),
};

/** `merges`: current parts of one building, or buildings without parts, into one. */
export const MERGES: ProposalKind = {
  key: "merges",
  schema: {
    type: "array",
    description:
      "Merge current parts of one building, or buildings without parts, whose footprints " +
      "share a stretch of wall, into one with a new roof. The largest keeps its objectid " +
      "unless continuing names another; the others end.",
    items: {
      type: "object",
      required: ["objectids", "roof", "eavesHeight"],
      properties: {
        objectids: { type: "array", items: { type: "string" }, minItems: 2 },
        continuing: { type: "string" },
        joinCloseCorners: JOIN_SCHEMA,
        ...ROOF_PROPERTIES,
      },
    },
  },
  propose: async (item, deps) => one(await proposedMerge(deps, item)),
};

/** `surfaceClasses`: boundary surfaces of a current part or building given another class. */
export const SURFACE_CLASS_CHANGES: ProposalKind = {
  key: "surfaceClasses",
  schema: {
    type: "array",
    description:
      "Give boundary surfaces of a current part or building another class, when the " +
      `data classifies them wrongly: ${SURFACE_CLASSES.join(", ")}. Each surface named ` +
      "ends and a new one with a new objectid takes its polygons; the others keep theirs.",
    items: {
      type: "object",
      required: ["objectid", "classes"],
      properties: {
        objectid: { type: "string", description: "The part or building." },
        classes: {
          type: "object",
          description: "The new class of each surface, by the surface's objectid.",
          additionalProperties: { enum: [...SURFACE_CLASSES] },
        },
      },
    },
  },
  propose: async (item, deps) => one(await proposedSurfaceClasses(deps, item)),
};
