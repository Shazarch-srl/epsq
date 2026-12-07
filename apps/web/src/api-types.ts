/** Shapes of API answers the editor reads, as apps/server sends them. */
import type { ChangeSet } from "@epsq/core";
import type { PropertyView } from "@epsq/schema";

/** A property of a class, marked when the project's profile requires it. */
export type ClassPropertyView = PropertyView & { readonly required?: true };

export interface StoredFinding {
  readonly id: string;
  readonly ruleId: string;
  readonly ruleVersion: number;
  readonly severity: "error" | "warning" | "info";
  readonly objectid?: string;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
  readonly status: "open" | "resolved" | "waived";
  readonly waiverReason?: string;
  /** False when the finding guards an invariant and must be fixed, not accepted. */
  readonly waivable: boolean;
  /** Whether it prevents the commit, under the project's profile. */
  readonly blocking: boolean;
}

/** A current feature's shape checked as stored, as `GET /geometry-check` sends it (R5). */
export interface GeometryCheck {
  readonly polygons: number;
  readonly findings: readonly Pick<
    StoredFinding,
    "ruleId" | "severity" | "objectid" | "message" | "details"
  >[];
}

/** The onboarding case installed with the database, as `GET /case` sends it (roadmap R2). */
export interface InstalledCase {
  readonly title: string;
  readonly summary: string;
  /** Where its guided assignment is, in the EPSq repository. */
  readonly tutorial: string;
  readonly steps: readonly { readonly step: string; readonly done: boolean }[];
}

/** The project's completeness profile, as `GET /profile` sends it. */
export interface Profile {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly required: readonly { readonly class: string; readonly properties: readonly string[] }[];
  /** Property → code list URL for its codes without a code space. */
  readonly codeLists: Readonly<Record<string, string>>;
  readonly blocking: readonly string[];
}

/** One profile requirement for one concrete class, as `GET /completeness` sends it. */
export interface RequirementCount {
  readonly className: string;
  readonly property: string;
  readonly features: number;
  readonly missing: number;
}

export interface ChangeSetView {
  readonly changeSet: ChangeSet;
  readonly findings: readonly StoredFinding[];
}

export interface ChangeSetSummary {
  readonly id: string;
  readonly intent: string;
  readonly status: ChangeSet["status"];
  readonly authorName: string;
  readonly createdAt: string;
  readonly operationCount: number;
}

export interface FeatureVersion {
  readonly objectid: string;
  readonly previousId: number;
  readonly newId: number;
}
