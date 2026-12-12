import type { Operation } from "./change-set.ts";
import { parseOperation } from "./operations.ts";

/** End this top-level feature's current version and the features it contains. */
export interface RemoveFeatureParams {
  readonly objectid: string;
  readonly baseVersion: number;
}

/** Pending removals by objectid, after applying any reversals in journal order. */
export function collectRemovals(
  operations: readonly Pick<Operation, "name" | "params">[],
): Map<string, RemoveFeatureParams> {
  const removals = new Map<string, RemoveFeatureParams>();
  for (const { name, params } of operations) {
    if (name !== "remove-feature" && name !== "revert-removal") continue;
    const parsed = parseOperation(name, params);
    if (!parsed.ok) throw new Error(`Journal holds an invalid operation: ${name}`);
    const op = parsed.value;
    if (op.name === "remove-feature") removals.set(op.params.objectid, op.params);
    if (op.name === "revert-removal") removals.delete(op.params.objectid);
  }
  return removals;
}
