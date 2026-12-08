/**
 * Change set lifecycle. Mirrored by triggers in packages/db/migrations/0001_ledger.sql:
 * keep both in sync (ADR-0004).
 *
 *   draft ──validate──► validated ──commit (person only)──► committed
 *     ▲                    │
 *     └─append operation───┘          draft | validated ──reject──► rejected
 *       or add a source
 */

import type { Agent, AgentKind } from "./provenance.ts";
import { err, ok, type Result } from "./result.ts";

/** Every state of a change set, from first to last. */
export const CHANGE_SET_STATUSES = ["draft", "validated", "committed", "rejected"] as const;
export type ChangeSetStatus = (typeof CHANGE_SET_STATUSES)[number];

/** One domain operation as recorded in the journal. */
export interface Operation {
  readonly seq: number;
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly agentId: string;
  /** ISO 8601 */
  readonly at: string;
}

export interface ChangeSet {
  readonly id: string;
  readonly intent: string;
  readonly authorId: string;
  readonly status: ChangeSetStatus;
  readonly sourceIds: readonly string[];
  readonly operations: readonly Operation[];
  readonly createdAt: string;
  readonly committedBy?: string;
  readonly committedAt?: string;
}

export type ChangeSetError =
  | { readonly code: "empty-intent" }
  | { readonly code: "frozen"; readonly status: ChangeSetStatus }
  | { readonly code: "not-draft"; readonly status: ChangeSetStatus }
  | { readonly code: "not-validated"; readonly status: ChangeSetStatus }
  | { readonly code: "no-operations" }
  | { readonly code: "no-sources" }
  | { readonly code: "blocking-findings"; readonly count: number }
  | { readonly code: "committer-not-person"; readonly kind: AgentKind };

type Outcome = Result<ChangeSet, ChangeSetError>;

/** Open a new draft. The intent becomes `reason_for_update` on commit, so it is required. */
export function createChangeSet(
  input: { readonly id: string; readonly intent: string; readonly authorId: string },
  now: Date,
): Outcome {
  const intent = input.intent.trim();
  if (intent === "") return err({ code: "empty-intent" });
  return ok({
    id: input.id,
    intent,
    authorId: input.authorId,
    status: "draft",
    sourceIds: [],
    operations: [],
    createdAt: now.toISOString(),
  });
}

/**
 * Record that the change set uses a source. Idempotent. A new source reopens a validated
 * change set as a draft, since provenance rules depend on its sources.
 */
export function addSource(changeSet: ChangeSet, sourceId: string): Outcome {
  if (isFrozen(changeSet)) return err({ code: "frozen", status: changeSet.status });
  if (changeSet.sourceIds.includes(sourceId)) return ok(changeSet);
  return ok({ ...changeSet, status: "draft", sourceIds: [...changeSet.sourceIds, sourceId] });
}

/** Append an operation. Appending to a validated change set reopens it as a draft. */
export function appendOperation(
  changeSet: ChangeSet,
  operation: Pick<Operation, "name" | "params" | "agentId">,
  now: Date,
): Outcome {
  if (isFrozen(changeSet)) return err({ code: "frozen", status: changeSet.status });
  const recorded: Operation = {
    ...operation,
    seq: changeSet.operations.length + 1,
    at: now.toISOString(),
  };
  return ok({ ...changeSet, status: "draft", operations: [...changeSet.operations, recorded] });
}

/** Mark a draft as validated, given the number of blocking findings from the latest run. */
export function markValidated(changeSet: ChangeSet, blockingFindings: number): Outcome {
  if (changeSet.status !== "draft") return err({ code: "not-draft", status: changeSet.status });
  if (blockingFindings > 0) return err({ code: "blocking-findings", count: blockingFindings });
  return ok({ ...changeSet, status: "validated" });
}

/** Commit a validated change set. Only a person can commit (ADR-0007). */
export function commit(changeSet: ChangeSet, committer: Agent, now: Date): Outcome {
  if (changeSet.status !== "validated") {
    return err({ code: "not-validated", status: changeSet.status });
  }
  if (changeSet.operations.length === 0) return err({ code: "no-operations" });
  if (changeSet.sourceIds.length === 0) return err({ code: "no-sources" });
  if (committer.kind !== "person") {
    return err({ code: "committer-not-person", kind: committer.kind });
  }
  return ok({
    ...changeSet,
    status: "committed",
    committedBy: committer.id,
    committedAt: now.toISOString(),
  });
}

/** Abandon a change set; it stays in the ledger for the record. */
export function reject(changeSet: ChangeSet): Outcome {
  if (isFrozen(changeSet)) return err({ code: "frozen", status: changeSet.status });
  return ok({ ...changeSet, status: "rejected" });
}

function isFrozen(changeSet: ChangeSet): boolean {
  return changeSet.status === "committed" || changeSet.status === "rejected";
}
