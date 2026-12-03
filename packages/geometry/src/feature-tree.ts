/**
 * A new feature as geometry tools build it and `create-feature` records it (ADR-0012): every
 * class, property name, objectid and coordinate spelled out.
 */
import type { Vec3 } from "./planarity.ts";

/** A planar polygon in the database CRS; rings are closed (first point = last point). */
export interface NewPolygon {
  readonly objectid: string;
  readonly exterior: readonly Vec3[];
  readonly interiors?: readonly (readonly Vec3[])[];
}

export type NewGeometry =
  | {
      readonly type: "MultiSurface";
      readonly objectid: string;
      readonly polygons: readonly NewPolygon[];
    }
  | {
      /** One closed shell. Polygons shared with boundary surfaces repeat their objectid. */
      readonly type: "Solid";
      readonly objectid: string;
      readonly shellObjectid: string;
      readonly polygons: readonly NewPolygon[];
    };

export interface NewFeature {
  readonly objectid: string;
  /** Qualified class name, e.g. `bldg:Building`. */
  readonly className: string;
  readonly geometries: readonly {
    /** Qualified geometry property, e.g. `core:lod2Solid`. */
    readonly property: string;
    readonly lod: string;
    readonly geometry: NewGeometry;
  }[];
  /** Contained features, e.g. boundary surfaces under `core:boundary`. */
  readonly children: readonly {
    readonly property: string;
    readonly feature: NewFeature;
  }[];
}
