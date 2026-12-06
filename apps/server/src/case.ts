/**
 * The onboarding case installed with the database (roadmap R2), when `GROMA_CASE` names its
 * folder: its `case.json` says what it is, its `check.sql` which steps are done. Other
 * projects set nothing and the editor names no case.
 */

/** What a case's `case.json` says about it. */
export interface CaseInfo {
  readonly title: string;
  readonly summary: string;
  /** Where its guided assignment is, in the EPSq repository. */
  readonly tutorial: string;
}

/** One step of the assignment, as the case's check reads it in the database. */
export interface CaseStep {
  readonly step: string;
  readonly done: boolean;
}

/** A case's `case.json`, or what is wrong with it. */
export function parseCase(
  json: unknown,
): { ok: true; value: CaseInfo } | { ok: false; error: string } {
  const record = typeof json === "object" && json !== null ? (json as Record<string, unknown>) : {};
  const text = (key: string) =>
    typeof record[key] === "string" && record[key].trim() !== "" ? record[key].trim() : undefined;
  const title = text("title");
  const summary = text("summary");
  const tutorial = text("tutorial");
  if (title === undefined || summary === undefined || tutorial === undefined) {
    return { ok: false, error: "case.json needs a title, a summary and a tutorial." };
  }
  return { ok: true, value: { title, summary, tutorial } };
}

/** The steps from the rows of a case's check: a "Step" and a "Status" of "done" or "to do". */
export const toSteps = (rows: readonly Record<string, unknown>[]): CaseStep[] =>
  rows.map((r) => ({ step: String(r.Step), done: r.Status === "done" }));
