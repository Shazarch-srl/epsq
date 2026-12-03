/** Shapes of API answers the editor reads, as apps/server sends them. */
import type { ChangeSet } from "@groma/core";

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
