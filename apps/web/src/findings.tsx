import type { StoredFinding } from "./api-types.ts";
import { useEditing } from "./editing.tsx";

/** How each severity reads in the UI: what it means for the commit, not a colour alone. */
export const SEVERITY: Record<StoredFinding["severity"], string> = {
  error: "Blocks commit",
  warning: "Warning",
  info: "Note",
};

/** What a finding means for the commit: the profile may make a warning block it too. */
export function findingLabel(finding: StoredFinding): string {
  if (finding.status === "waived") return "Accepted";
  return finding.blocking ? SEVERITY.error : SEVERITY[finding.severity];
}

const RANK: Record<StoredFinding["severity"], number> = { error: 0, warning: 1, info: 2 };

/**
 * Open findings of the change set being worked on, by objectid (guidelines, interaction
 * rule 4). A committed or rejected change set's findings are history, not problems to show.
 */
export function useOpenFindings(): ReadonlyMap<string, readonly StoredFinding[]> {
  const { open } = useEditing();
  const live = open?.changeSet.status === "draft" || open?.changeSet.status === "validated";
  const findings = live ? open.findings : [];
  const current = findings.filter((f) => f.status === "open" && f.objectid);
  return Map.groupBy(current, (f) => f.objectid ?? "");
}

/** The most severe of some findings, or undefined for none. */
export function worst(findings: readonly StoredFinding[]): StoredFinding["severity"] | undefined {
  return findings.reduce<StoredFinding["severity"] | undefined>(
    (w, f) => (w === undefined || RANK[f.severity] < RANK[w] ? f.severity : w),
    undefined,
  );
}

/**
 * Findings of the same problem together, in the order their first comes; accepted ones apart
 * from open ones, and by their reason.
 */
export function sameProblem(
  findings: readonly StoredFinding[],
): [StoredFinding, ...StoredFinding[]][] {
  const groups = Map.groupBy(findings, (f) => JSON.stringify([f.status, f.waiverReason, f.kind]));
  return [...groups.values()] as [StoredFinding, ...StoredFinding[]][]; // groupBy makes none empty
}

/** The property a finding is about, when a rule names one. */
export const propertyOf = (finding: StoredFinding): string | undefined =>
  typeof finding.details.property === "string" ? finding.details.property : undefined;

/** A compact mark for a row: shape and text as well as colour. */
export function FindingMark(props: { readonly findings: readonly StoredFinding[] }) {
  const severity = worst(props.findings);
  if (severity === undefined) return null;
  const count = props.findings.length;
  const blocks = props.findings.some((f) => f.blocking);
  const text = `${count} open finding${count === 1 ? "" : "s"}${blocks ? ", blocks commit" : ""}`;
  return (
    <span className={`finding-mark mark-${severity}`} title={text}>
      <span aria-hidden="true">{severity === "info" ? "i" : "!"}</span>
      <span className="visually-hidden">{text}</span>
    </span>
  );
}
