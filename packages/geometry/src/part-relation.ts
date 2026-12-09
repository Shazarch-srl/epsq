/**
 * How a construction holds what it is made of (OGC 20-010 §§8.15.1, 8.16.1.2, 8.17.1.3,
 * 8.18.1.3; ADR-0027): the surfaces that bound it, and the parts of its own kind it contains.
 */
import { BUILDING_CLASS } from "./building.ts";
import type { NewFeature } from "./feature-tree.ts";

export const BUILDING_BOUNDARY_PROPERTY = "core:boundary";

/**
 * What the part tool works on: a construction, whose parts are closed shells standing on the
 * ground (OGC 20-010 §8.15.1.1), unlike a road's sections or a building's storeys.
 */
export const CONSTRUCTION_CLASS = "con:AbstractConstruction";

/**
 * How a construction contains parts of its own kind: the class of the whole, of its parts and
 * the property that holds them. The registry gives it for any class (`partRelation`).
 */
export interface PartRelation {
  readonly whole: string;
  readonly part: string;
  readonly property: string;
}

/** The relation of the buildings the tools draw (OGC 20-010 §8.17.1.3). */
export const BUILDING_PARTS: PartRelation = {
  whole: BUILDING_CLASS,
  part: "bldg:BuildingPart",
  property: "bldg:buildingPart",
};

/**
 * The features a tree contains besides the surfaces that bound it: the parts of a building,
 * bridge or tunnel, whatever the class, so a draft needs no registry to tell them apart.
 */
export function containedFeatures(tree: NewFeature): readonly NewFeature[] {
  return tree.children.flatMap((c) =>
    c.property === BUILDING_BOUNDARY_PROPERTY ? [] : [c.feature],
  );
}
