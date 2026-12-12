/** What every route that writes shares: who may write, and how an outcome is answered. */
import type { Context } from "hono";
import type { Outcome } from "./transaction.ts";

/** Who the server works for, and why the database may not be written (absent when it may). */
export interface WriteGuard {
  readonly person: string | undefined;
  readonly readOnly: string | undefined;
}

/** The person who may write, or the answer saying why nobody may. */
export function writer(
  c: Context,
  guard: WriteGuard,
):
  | { readonly person: string; readonly refused?: undefined }
  | { readonly person?: undefined; readonly refused: Response } {
  if (guard.readOnly !== undefined) {
    return {
      refused: c.json({ error: `This database is open read-only: ${guard.readOnly}.` }, 403),
    };
  }
  return guard.person === undefined
    ? {
        refused: c.json(
          { error: "Nobody is named to edit: the server was started without a person." },
          401,
        ),
      }
    : { person: guard.person };
}

/** An outcome as a response: its value, or its error with its status. */
export const answer = <T>(c: Context, outcome: Outcome<T>) =>
  outcome.ok
    ? c.json(outcome.value as object)
    : c.json({ error: outcome.error, details: outcome.details }, outcome.status);
