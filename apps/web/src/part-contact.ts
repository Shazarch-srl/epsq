import { type BuildingPartSide, buildingPartSideContains, type Vec3 } from "@epsq/geometry";

export interface ContactSide extends BuildingPartSide {
  readonly label: string;
}

/** A vertex snapped to a part's side, with exact coordinates in the database CRS. */
export interface PartContactPoint {
  readonly side: ContactSide;
  readonly crs: Vec3;
}

/** The shared side confirmed by the first two vertices, including a start at a junction. */
export function sharedPartSide(
  corners: readonly { readonly side?: ContactSide; readonly crs: Vec3 }[],
): ContactSide | undefined {
  const [first, second] = corners;
  const side = second?.side;
  return first?.side !== undefined &&
    side !== undefined &&
    first.side.part === side.part &&
    buildingPartSideContains(side, first.crs)
    ? side
    : undefined;
}
