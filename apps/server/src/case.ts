/**
 * The onboarding case installed with the database (roadmap R2), when `EPSQ_CASE` names its
 * folder: its `case.json` says what it is, its `check.sql` which steps are done. Other
 * projects set nothing and the editor names no case.
 */
import type { Source } from "@epsq/core";
import type { Editing } from "./editing.ts";
import type { Outcome } from "./transaction.ts";

/** What a case's `case.json` says about it. */
export interface CaseInfo {
  readonly title: string;
  readonly summary: string;
  /** Where its guided assignment is, in the EPSq repository. */
  readonly tutorial: string;
  /** The assignment's page in the case's `guide/`, where the case ships one to read. */
  readonly guide?: string;
  /** Official source of the model used by the case. */
  readonly modelSource?: string;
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
  const guide = text("guide");
  const modelSource = text("modelSource");
  if (title === undefined || summary === undefined || tutorial === undefined) {
    return { ok: false, error: "case.json needs a title, a summary and a tutorial." };
  }
  if (
    record.modelSource !== undefined &&
    (modelSource === undefined || !/^https?:\/\//i.test(modelSource))
  ) {
    return { ok: false, error: "case.json modelSource needs an HTTP or HTTPS URL." };
  }
  return {
    ok: true,
    value: {
      title,
      summary,
      tutorial,
      ...(guide === undefined ? {} : { guide }),
      ...(modelSource === undefined ? {} : { modelSource }),
    },
  };
}

/** The steps from the rows of a case's check: a "Step" and a "Status" of "done" or "to do". */
export const toSteps = (rows: readonly Record<string, unknown>[]): CaseStep[] =>
  rows.map((r) => ({ step: String(r.Step), done: r.Status === "done" }));

/**
 * A colleague's draft a case puts in front of the trainee (a case's `draft.json`): a person,
 * what it is for, its source and its operations, opened through the same domain operations
 * as an edit in the editor.
 */
export interface CaseDraft {
  readonly person: string;
  readonly intent: string;
  readonly source: Omit<Source, "id">;
  readonly operations: readonly { readonly name: string; readonly params: unknown }[];
}

/** A case's `draft.json`, or what is wrong with it. The operations are checked when opened. */
export function parseDraft(
  json: unknown,
): { ok: true; value: CaseDraft } | { ok: false; error: string } {
  const record = typeof json === "object" && json !== null ? (json as Record<string, unknown>) : {};
  const { person, intent, source, operations } = record;
  const titled =
    typeof source === "object" &&
    source !== null &&
    typeof (source as Record<string, unknown>).title === "string" &&
    typeof (source as Record<string, unknown>).kind === "string";
  if (
    typeof person !== "string" ||
    typeof intent !== "string" ||
    !titled ||
    !Array.isArray(operations) ||
    operations.some((o) => typeof o?.name !== "string")
  ) {
    return {
      ok: false,
      error:
        "draft.json needs a person, an intent, a source with a kind and a title, and operations.",
    };
  }
  return { ok: true, value: { person, intent, source: source as CaseDraft["source"], operations } };
}

/**
 * Opens the draft as its person: records its source, starts the change set, appends the
 * operations and validates them, as the editor does after every change. A change set with the same intent already in the ledger is left as it is:
 * answers its id with `opened: false`.
 */
export async function openDraft(
  editing: Editing,
  draft: CaseDraft,
): Promise<Outcome<{ readonly id: string; readonly opened: boolean }>> {
  const existing = await editing.changeSets();
  if (!existing.ok) return existing;
  const same = existing.value.find((c) => c.intent === draft.intent);
  if (same !== undefined) return { ok: true, value: { id: same.id, opened: false } };
  const source = await editing.createSource(draft.person, draft.source);
  if (!source.ok) return source;
  const created = await editing.create(draft.person, draft.intent);
  if (!created.ok) return created;
  const { id } = created.value.changeSet;
  const sourced = await editing.addSource(draft.person, id, source.value.id);
  if (!sourced.ok) return sourced;
  const appended = await editing.appendAll(draft.person, id, draft.operations);
  if (!appended.ok) return appended;
  const validated = await editing.validate(draft.person, id);
  return validated.ok ? { ok: true, value: { id, opened: true } } : validated;
}
