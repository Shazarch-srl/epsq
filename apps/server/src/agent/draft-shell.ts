/** A feature's walls and openings as an open draft leaves them, for the agent's tools. */
import { err, OPENINGS, type Operation, ok, pendingReshape, type Result } from "@epsq/core";
import { pendingShell, type Shell3 } from "@epsq/geometry";

/**
 * `stored`, the committed shell of `objectid`, with the openings the draft's operations already
 * give it; or why they cannot be edited, when the draft reshapes it with another tool.
 */
export function shellInDraft(
  stored: Shell3,
  objectid: string,
  drafted: readonly Pick<Operation, "name" | "params">[],
): Result<Shell3, string> {
  const pending = pendingReshape(drafted, objectid, OPENINGS.tool);
  if (pending === "other") {
    return err(`${objectid}: the draft already reshapes it another way; undo that step first.`);
  }
  return ok(pending === undefined ? stored : pendingShell(stored, pending));
}
