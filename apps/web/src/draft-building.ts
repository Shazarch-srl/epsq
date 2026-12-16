/**
 * A building drawn in the open change set, opened again to take another part before it is
 * committed (ADR-0020): the raw parts it is drawn with, rebuilt from the inputs its tool
 * recorded, so the part tool assembles them anew with the next one.
 */
import {
  collectCreations,
  err,
  type NewFeature,
  type Operation,
  ok,
  type Result,
} from "@epsq/core";
import { BUILDING_PARTS, containedFeatures, toFootprint } from "@epsq/geometry";
import { useMemo } from "react";
import { buildFeature } from "./build-feature.ts";
import { useEditing } from "./editing.tsx";
import { makerOf } from "./makers.ts";
import { generatorOf, readBuildingAssemblyInputs, readToolInputs } from "./tool-inputs.ts";

/** A building of the change set, ready to take another part. */
export interface DraftBuilding {
  /** Its objectid, which the building keeps once it is assembled again. */
  readonly root: string;
  /** Its parts as drawn; a building drawn as one solid so far is its own first part. */
  readonly parts: readonly NewFeature[];
  readonly virtual: boolean;
}

type Operations = readonly Pick<Operation, "name" | "params">[];

/** A building drawn as one solid so far, as the first of its parts. */
export const asFirstPart = (building: NewFeature): NewFeature => ({
  ...building,
  objectid: `${building.objectid}-first`,
  className: BUILDING_PARTS.part,
});

/** The feature created in the change set that is, or contains, `objectid`; undefined if none. */
export function draftRoot(operations: Operations, objectid: string): NewFeature | undefined {
  const created = collectCreations(operations);
  return (
    created.get(objectid) ??
    [...created.values()].find((root) =>
      containedFeatures(root).some((part) => part.objectid === objectid),
    )
  );
}

/**
 * `building`, created in the change set, as the parts it is drawn with; or why it cannot take
 * another one before it is committed.
 */
export function draftBuildingParts(
  operations: Operations,
  building: NewFeature,
): Result<DraftBuilding, string> {
  const generator = generatorOf(operations, building.objectid);
  const assembly = readBuildingAssemblyInputs(generator);
  const read = assembly?.read ?? readToolInputs(generator);
  const maker = read && makerOf(read.kind, building.className);
  if (read === undefined || maker === undefined)
    return err("Only a building drawn in EPSq takes parts before it is committed: commit it first");
  if (read.shape.lod !== 2) return err("Parts are drawn in LoD 2: reshape the building in LoD 2");
  const root = building.objectid;
  if (assembly === undefined) return ok({ root, parts: [asFirstPart(building)], virtual: false });
  // Its last part is recorded as the fields it was drawn with, as for Continue editing parts.
  const footprint = toFootprint(read.points);
  const last = footprint.ok
    ? buildFeature(maker, assembly.lastPartId, [], footprint.footprint, read.shape, true)
    : undefined;
  if (last?.ok !== true)
    return err("Its last part can no longer be drawn from what was recorded: draw it again");
  const parts = [...assembly.parts, last.feature];
  return ok({ root, parts, virtual: assembly.virtual });
}

/**
 * The building of the change set that the selected new feature is or belongs to, ready to
 * take a part, or why it cannot; undefined when the selection is nothing the change set
 * creates. `partsCheck` says whether its class takes parts, as the registry does.
 */
export function useDraftExtension(
  selectedNew: string | undefined,
  partsCheck: (className: string) => string | undefined,
): Result<DraftBuilding, string> | undefined {
  const { open } = useEditing();
  return useMemo(() => {
    const operations = open?.changeSet.operations ?? [];
    const building = selectedNew === undefined ? undefined : draftRoot(operations, selectedNew);
    if (building === undefined) return undefined;
    const refusal = partsCheck(building.className);
    return refusal === undefined ? draftBuildingParts(operations, building) : err(refusal);
  }, [open, selectedNew, partsCheck]);
}
