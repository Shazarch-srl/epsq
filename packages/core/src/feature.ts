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
  /** The ADE that defines the class, when one does (3DCityDB's ADE table). */
  readonly ade?: string;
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
  readonly isTopLevel?: boolean;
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
  /** The EPSq change set that ended this version without a successor. */
  readonly endedBy?: {
    readonly intent: string;
    readonly committedBy: string;
  };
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
      /** When the source was captured (a survey's date), ISO 8601. */
      readonly capturedAt?: string;
    }[];
    /** Properties the change set ended up setting on this feature. */
    readonly properties: readonly string[];
    /** Where a source states the values it set, by property, when the proposal said (ADR-0035). */
    readonly evidence: Readonly<Record<string, string>>;
    /** Who proposed its operations on this feature, when not only the committer. */
    readonly proposedBy: readonly Proposer[];
    /** Features it created inside this version: a door, a new roof surface. */
    readonly added: readonly ContainedFeature[];
    /** Features it ended that were inside the version before. */
    readonly removed: readonly ContainedFeature[];
  };
  /** What this version changed from the one before it; unset for the oldest version. */
  readonly changes?: readonly PropertyChange[];
}

/** A feature inside another, as a version's history names it. */
export interface ContainedFeature {
  readonly objectid: string;
  readonly className: string;
}

/** An agent that proposed operations: a person, or a model working for one (ADR-0014). */
export interface Proposer {
  readonly name: string;
  readonly kind: "person" | "software" | "llm";
  /** For a model: the person it worked for and what they asked, word for word. */
  readonly requestedBy?: string;
  readonly instruction?: string;
}

/** An operation as far as who proposed it: its parameters and its agent. */
export interface ProposedOperation {
  readonly params: Readonly<Record<string, unknown>>;
  readonly agent: string;
  readonly kind: Proposer["kind"];
}

/**
 * The distinct proposers of `operations`; none when the person `reviewer` proposed them all,
 * since then there is nobody else to name. With no reviewer, every one.
 */
export function proposersOf(
  operations: readonly ProposedOperation[],
  reviewer: string | undefined,
): Proposer[] {
  const byKey = new Map<string, Proposer>();
  for (const { params, agent, kind } of operations) {
    const proposer: Proposer = {
      name: agent,
      kind,
      ...(typeof params.requestedBy === "string" ? { requestedBy: params.requestedBy } : {}),
      ...(typeof params.instruction === "string" ? { instruction: params.instruction } : {}),
    };
    byKey.set(JSON.stringify(proposer), proposer);
  }
  const all = [...byKey.values()];
  return all.every((p) => p.kind === "person" && p.name === reviewer) ? [] : all;
}

/** A top-level property whose values differ between two versions of a feature. */
export interface PropertyChange {
  readonly property: string;
  readonly before: readonly PropertyValue[];
  readonly after: readonly PropertyValue[];
}

/**
 * What a value says, without what the copy of a version renews: row ids and geometry ids
 * change with every commit (ADR-0010), so a geometry counts as the same here; a new shape is
 * told by the operation that made it. A referenced feature is its objectid.
 */
function signature(value: PropertyValue): string {
  const reference =
    value.reference === undefined
      ? undefined
      : value.reference.kind === "feature"
        ? `${value.reference.relation} ${value.reference.feature.objectid}`
        : value.reference.kind;
  return JSON.stringify([
    value.type,
    value.value,
    [...value.qualifiers].map((q) => `${q.name}=${q.value}`).sort(),
    reference,
    value.children.map(signature).sort(),
  ]);
}

/** Whether two lists hold the same values, in any order. */
export function sameValues(a: readonly PropertyValue[], b: readonly PropertyValue[]): boolean {
  if (a.length !== b.length) return false;
  const left = a.map(signature).sort();
  const right = b.map(signature).sort();
  return left.every((s, i) => s === right[i]);
}

/** The top-level properties whose values differ from `before` to `after`, by name. */
export function changedProperties(
  before: readonly PropertyValue[],
  after: readonly PropertyValue[],
): PropertyChange[] {
  const byName = (values: readonly PropertyValue[]) => {
    const map = new Map<string, PropertyValue[]>();
    for (const v of values) map.set(v.name, [...(map.get(v.name) ?? []), v]);
    return map;
  };
  const was = byName(before);
  const is = byName(after);
  return [...new Set([...was.keys(), ...is.keys()])]
    .map((property) => ({
      property,
      before: was.get(property) ?? [],
      after: is.get(property) ?? [],
    }))
    .filter((c) => !sameValues(c.before, c.after));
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

/**
 * A feature a change set changes, read for its review (roadmap R4): its values when the change
 * set was opened and, if another commit changed the feature since, its values now.
 */
export interface EditedFeature {
  readonly objectid: string;
  /** The version current when the change set was opened; unset if the feature did not exist. */
  readonly opened?: number;
  /** The current version, when another commit made it after the change set was opened. */
  readonly since?: FeatureVersionRecord;
  /** Each property the change set sets on it. `now` is set when it differs from `opened`. */
  readonly properties: readonly {
    readonly property: string;
    readonly opened: readonly PropertyValue[];
    readonly now?: readonly PropertyValue[];
  }[];
}

/** What a change set's review compares, and who proposed its operations besides its author. */
export interface ChangeSetComparison {
  readonly features: readonly EditedFeature[];
  readonly proposedBy: readonly Proposer[];
}
