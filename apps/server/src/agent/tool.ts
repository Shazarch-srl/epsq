/**
 * What every agent tool shares (ADR-0014, ADR-0036): its shape, its outcome, and the readers of
 * the arguments a model sends. The same tools answer MCP clients and the editor's assistant.
 */
import type { Registry } from "@epsq/schema";
import type { ChangeSetView, Editing } from "../editing.ts";
import type { ReadStore } from "../reads.ts";
import type { FacadeStore, Photo } from "./photos.ts";

/** What the tools read and write through, and who calls them. */
export interface ToolDeps {
  readonly version: string;
  readonly store: ReadStore;
  readonly editing?: Editing;
  /** Photos laid on walls (ADR-0022), where the ledger keeps them. */
  readonly facades?: FacadeStore;
  /** Whether `editing` may write; on a read-only database only the read tools are offered. */
  readonly writable?: boolean;
  /** The person the models work for; without one, only the read tools are offered. */
  readonly person: string | undefined;
  /** A fresh unique suffix for objectids of proposed buildings. */
  readonly newId: () => string;
}

/** What a tool call answers: data for the model, or a problem it can fix and retry. */
export type ToolOutcome =
  | { readonly ok: true; readonly value: object }
  | { readonly ok: false; readonly error: string };

/**
 * What a tool may do (ADR-0036): read anything, or write draft change sets, which only a
 * person commits. No tool commits, waives a finding or discards a change set.
 */
export type ToolAccess = "read" | "draft";

/** An agent tool: what a client lists, and the call that answers it. */
export interface Tool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: object;
  readonly access: ToolAccess;
  /** `photos` are those the person gave with the request, in their order; MCP carries none. */
  call(args: Record<string, unknown>, photos?: readonly Photo[]): Promise<ToolOutcome>;
}

/** A tool's answer, and the readers of the loosely typed arguments a model sends. */
export const ok = (value: object): ToolOutcome => ({ ok: true, value });
export const fail = (error: string): ToolOutcome => ({ ok: false, error });
export const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
/** A refusal's problems as one text, each message once, for a model to read. */
export const problemText = (problems: readonly { readonly message: string }[]) =>
  [...new Set(problems.map((p) => p.message))].join(" ");
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
/** A whole number from `min` to `max`, or undefined for anything else. */
export const wholeNumber = (value: unknown, min: number, max: number): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : undefined;

/** A registered class from its qualified name or, when unambiguous, its local name. */
export function resolveClass(registry: Registry, name: unknown): string | undefined {
  if (typeof name !== "string" || name === "") return undefined;
  if (registry.classes.has(name)) return name;
  const local = name.toLowerCase();
  const matches = [...registry.classes.keys()].filter(
    (k) => k.split(":").at(-1)?.toLowerCase() === local,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

/** Most features one group of findings names; the rest are counted. */
const FLAGGED = 20;

/**
 * Findings as a model reads them: one entry for all those of the same problem, worded as the
 * first, so that an import with thousands of defects still fits in an answer.
 */
function findingsByKind(findings: ChangeSetView["findings"]) {
  const groups = Map.groupBy(findings, (f) => JSON.stringify([f.status, f.waiverReason, f.kind]));
  return [...groups.values()].flatMap((alike) => {
    const [first] = alike;
    if (first === undefined) return [];
    const objectids = [...new Set(alike.flatMap((f) => f.objectid ?? []))];
    return {
      rule: first.ruleId,
      severity: first.severity,
      message: first.message,
      ...(first.objectid === undefined ? {} : { objectid: first.objectid }),
      blocking: first.blocking && first.status === "open",
      ...(first.status === "waived" ? { accepted: first.waiverReason } : {}),
      ...(alike.length === 1
        ? {}
        : {
            count: alike.length,
            features: objectids.length,
            objectids: objectids.slice(0, FLAGGED),
          }),
    };
  });
}

/** A draft's state as tools report it, and who reviews it: the person, when known. */
export function summary(view: ChangeSetView, person: string | undefined) {
  const { changeSet, findings } = view;
  return {
    changeSet: { id: changeSet.id, status: changeSet.status, intent: changeSet.intent },
    findings: findingsByKind(findings),
    next: `${person ?? "A person"} reviews and commits change set ${changeSet.id} in the EPSq editor.`,
  };
}
