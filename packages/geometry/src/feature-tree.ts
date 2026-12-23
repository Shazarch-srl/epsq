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
  /**
   * In a creation: other features this one names through a feature property without holding
   * them, as a storey lists the rooms its building contains. Each is created in the same change
   * set or current.
   */
  readonly references?: readonly { readonly property: string; readonly objectid: string }[];
  /**
   * In a reshape (ADR-0017): properties whose values all end, though the tree gives none, e.g.
   * a wall's last opening removed, or the LoD 3 shell of a feature left without openings
   * (ADR-0024).
   */
  readonly emptied?: readonly string[];
  /**
   * On the root of a reshape: every geometry below this LoD in the feature and the features
   * it keeps ends, as a redrawn LoD 2 would leave an older LoD 1 out of step (ADR-0029).
   */
  readonly endsBelowLod?: string;
}

/**
 * A feature's geometries and those of the features it contains, as geometry checks read them:
 * a new feature, or a current one read back from the database.
 */
export interface GeometryTree {
  readonly objectid: string;
  readonly geometries: readonly { readonly geometry: NewGeometry }[];
  /** `property` is the qualified property holding the child, e.g. `con:fillingSurface`. */
  readonly children: readonly { readonly property?: string; readonly feature: GeometryTree }[];
}
