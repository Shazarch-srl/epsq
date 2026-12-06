/**
 * Read model of features as the editor shows them. Produced by @epsq/db, consumed by the UI.
 * Dates are ISO 8601 strings; coordinates are in the database CRS.
 */

export interface FeatureSummary {
  readonly id: number;
  readonly objectid: string;
  /** Qualified class name, e.g. `ns:ClassName`. */
  readonly className: string;
  /** Display label (CityGML `core:name`), when the feature has one. */
  readonly name?: string;
}

/**
 * The property that names a feature. Its type is gml:CodeType, whose code space is optional:
 * without one the value is a plain name, not a code (GML 3.2.1, OGC 07-036, gml:CodeType).
 */
export const NAME_PROPERTY = "core:name";

export interface ClassCount {
  readonly className: string;
  readonly count: number;
}

/** What 3DCityDB records about a feature version's origin and lifespan. */
export interface FeatureProvenance {
  readonly creationDate?: string;
  /** Set when this version has been superseded or deleted (ADR-0003). */
  readonly terminationDate?: string;
  readonly validFrom?: string;
  readonly validTo?: string;
  readonly lastModificationDate?: string;
  readonly updatingPerson?: string;
  readonly reasonForUpdate?: string;
  readonly lineage?: string;
}

export type PropertyReference =
  | {
      readonly kind: "feature";
      readonly relation: "contains" | "relates";
      readonly feature: FeatureSummary;
    }
  | { readonly kind: "geometry"; readonly id: number }
  | { readonly kind: "address"; readonly id: number }
  | { readonly kind: "other"; readonly table: string; readonly id: number };

/** One property value, interpreted through the schema registry. */
export interface PropertyValue {
  readonly id: number;
  /** Qualified property name, e.g. `ns:name`. */
  readonly name: string;
  /** Qualified data type, e.g. `core:Code`. */
  readonly type?: string;
  /** Help text from the schema registry. */
  readonly description?: string;
  readonly value?: string | number;
  /** For a code: its definition in the codelist named by the code space. */
  readonly definition?: string;
  /** Qualifiers such as code space, unit of measure or LoD. */
  readonly qualifiers: readonly { readonly name: string; readonly value: string }[];
  readonly reference?: PropertyReference;
  readonly children: readonly PropertyValue[];
}

export interface Envelope {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface FeatureDetail extends FeatureSummary {
  /**
   * The features that contain this one, outermost first: a building and its part for a wall
   * of the part; empty for a top-level feature.
   */
  readonly ancestors: readonly FeatureSummary[];
  readonly identifier?: string;
  readonly classDescription?: string;
  readonly envelope?: Envelope;
  readonly provenance: FeatureProvenance;
  readonly properties: readonly PropertyValue[];
  /** What the profile asks of it and it lacks, as validation judges it; unset without one. */
  readonly missing?: readonly MissingProperty[];
}

/** A property the profile asks of a feature and it lacks (ADR-0013). */
export interface MissingProperty {
  readonly property: string;
  /** Set when its parts stand in for it (a building's for its roof type): those lacking it. */
  readonly parts?: { readonly lacking: readonly FeatureSummary[]; readonly of: number };
}

/** One version of a feature and, when EPSq committed it, why, by whom and from what. */
export interface FeatureVersionRecord {
  /** FEATURE row id of this version. */
  readonly id: number;
  readonly creationDate?: string;
  /** Unset for the current version. */
  readonly terminationDate?: string;
  readonly reasonForUpdate?: string;
  readonly updatingPerson?: string;
  readonly changeSet?: {
    readonly id: string;
    readonly intent: string;
    readonly committedBy: string;
    readonly committedAt: string;
    readonly sources: readonly {
      readonly id: string;
      readonly kind: string;
      readonly title: string;
    }[];
    /** Properties the change set ended up setting on this feature. */
    readonly properties: readonly string[];
  };
}

/**
 * Where the value of `property` in version `versionId` comes from: the newest version at or
 * before it whose change set set the property, else the oldest version (the data EPSq
 * started from). `history` is newest first, as `GET /history` returns it.
 */
export function valueOrigin(
  history: readonly FeatureVersionRecord[],
  versionId: number,
  property: string,
): FeatureVersionRecord | undefined {
  const start = history.findIndex((v) => v.id === versionId);
  if (start < 0) return undefined;
  const older = history.slice(start);
  return older.find((v) => v.changeSet?.properties.includes(property)) ?? older.at(-1);
}
