/** The feature a new-feature tool's fields make, or what keeps them from making one. */
import type { NewFeature } from "@epsq/core";
import {
  buildArea,
  buildBuilding,
  buildBuildingPart,
  buildObject,
  buildTree,
  type Footprint,
  type Vec3,
} from "@epsq/geometry";
import type { Maker } from "./makers.ts";
import type { ContactSide } from "./part-contact.ts";
import { objectShapeOf, roofOf, type Shape, treeOf } from "./tool-inputs.ts";

/** A corner, or the point an object stands at: Earth-centred and in the database CRS. */
export interface Corner {
  readonly ecef: Vec3;
  readonly crs: Vec3;
  readonly side?: ContactSide;
}

export const num = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));

/** What a tool's fields make: a feature, the problems that stop it, or nothing yet. */
export type Built =
  | { readonly ok: true; readonly feature: NewFeature }
  | { readonly ok: false; readonly problems: readonly string[] }
  | undefined;

/** The feature the fields make, or what keeps them from making one. */
export function buildFeature(
  maker: Maker,
  objectid: string,
  corners: readonly Corner[],
  footprint: Footprint | undefined,
  shape: Shape,
  part: boolean,
): Built {
  const base = num(shape.base);
  if (!Number.isFinite(base))
    return { ok: false, problems: ["Enter the ground height in metres."] };
  if (maker.kind === "tree" || maker.kind === "object") {
    const point = corners[0];
    if (point === undefined) return undefined;
    const at: Vec3 = [point.crs[0], point.crs[1], base];
    return maker.kind === "tree"
      ? buildTree({ objectid, at, ...treeOf(shape) })
      : buildObject({ objectid, className: maker.className, at, shape: objectShapeOf(shape) });
  }
  if (footprint === undefined) return undefined;
  if (maker.kind === "area") {
    const made = buildArea({
      objectid,
      className: maker.className,
      outline: footprint,
      height: base,
      lod: shape.areaLod,
    });
    return made.ok ? made : { ok: false, problems: [made.problem] };
  }
  const input = {
    objectid,
    footprint,
    baseHeight: base,
    eavesHeight: num(shape.eaves),
    roof: roofOf(shape),
  };
  if (
    !Number.isFinite(input.eavesHeight) ||
    (input.roof.type !== "flat" && !Number.isFinite(input.roof.ridgeHeight))
  ) {
    return { ok: false, problems: ["Enter the roof heights in metres."] };
  }
  const made = part ? buildBuildingPart(input) : buildBuilding({ ...input, lod: shape.lod });
  return made.ok ? made : { ok: false, problems: made.problems.map((p) => p.message) };
}
