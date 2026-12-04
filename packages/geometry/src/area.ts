/**
 * The area tool (ADR-0006, ADR-0012): an outline drawn on the ground becomes an area — land
 * use, plant cover, water, a square or a road — one flat polygon facing up, ready for
 * `create-feature`. Geometry tools are where CityGML class and property names are allowed
 * (AGENTS.md).
 *
 * CityGML 3.0 (OGC 20-010): `luse:LandUse` (§7.8) is a thematic surface with
 * `core:lod1..3MultiSurface`; `veg:PlantCover` (§7.12), `wtr:WaterBody` (§7.14), `tran:Square`
 * and `tran:Road` (§7.11) are spaces, whose footprint-like LoD 0 shape is
 * `core:lod0MultiSurface` (Core, AbstractSpace). Which LoDs a class has is read from the
 * registry, and the editor uses the lowest one.
 */
import type { NewFeature } from "./feature-tree.ts";
import type { Footprint } from "./footprint.ts";
import type { Vec3 } from "./planarity.ts";

/** The classes this tool makes, for the editor to offer and name. */
export const AREA_CLASSES = [
  "luse:LandUse",
  "veg:PlantCover",
  "wtr:WaterBody",
  "tran:Square",
  "tran:Road",
] as const;
export type AreaClass = (typeof AREA_CLASSES)[number];

export interface AreaInput {
  readonly objectid: string;
  readonly className: AreaClass;
  readonly outline: Footprint;
  /** Height of the flat area, in the CRS's vertical reference (m). */
  readonly height: number;
  readonly lod: 0 | 1 | 2 | 3;
}

/** The geometry property an area of `lod` is stored under. */
export const areaProperty = (lod: number) => `core:lod${lod}MultiSurface`;

/** Build the area's tree, or say why the inputs cannot make one. */
export function buildArea(
  input: AreaInput,
):
  | { readonly ok: true; readonly feature: NewFeature }
  | { readonly ok: false; readonly problem: string } {
  if (!Number.isFinite(input.height)) return { ok: false, problem: "Enter the height in metres." };
  const { objectid, lod } = input;
  // The outline is counter-clockwise seen from above, so the polygon faces up.
  const ring: Vec3[] = input.outline.points.map(([x, y]) => [x, y, input.height]);
  const first = ring[0];
  if (first === undefined) return { ok: false, problem: "Draw the outline first." };
  return {
    ok: true,
    feature: {
      objectid,
      className: input.className,
      geometries: [
        {
          property: areaProperty(lod),
          lod: String(lod),
          geometry: {
            type: "MultiSurface",
            objectid: `${objectid}-lod${lod}-ms`,
            polygons: [{ objectid: `${objectid}-lod${lod}-poly`, exterior: [...ring, first] }],
          },
        },
      ],
      children: [],
    },
  };
}
