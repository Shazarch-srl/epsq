import { describe, expect, it } from "vitest";
import type { StoredFinding } from "./api-types.ts";
import { findingLabel, sameProblem } from "./findings.tsx";

const finding = (id: string, kind: string, waiverReason?: string): StoredFinding => ({
  id,
  kind,
  ruleId: "geometry.invalid-ring",
  ruleVersion: 1,
  severity: "error",
  message: id,
  details: {},
  waivable: true,
  blocking: true,
  ...(waiverReason === undefined ? { status: "open" } : { status: "waived", waiverReason }),
});

describe("what a finding means for the commit", () => {
  it("is said until it is accepted", () => {
    expect(findingLabel(finding("1", "a"))).toBe("Blocks commit");
    expect(findingLabel(finding("1", "a", "As delivered"))).toBe("Accepted");
  });
});

describe("findings of the same problem", () => {
  it("come together where their first one was", () => {
    const groups = sameProblem([finding("1", "a"), finding("2", "b"), finding("3", "a")]);
    expect(groups.map((g) => g.map((f) => f.id))).toEqual([["1", "3"], ["2"]]);
  });

  it("stay apart once accepted, and for each reason", () => {
    const groups = sameProblem([
      finding("1", "a"),
      finding("2", "a", "As delivered"),
      finding("3", "a", "Checked on site"),
      finding("4", "a", "As delivered"),
    ]);
    expect(groups.map((g) => g.map((f) => f.id))).toEqual([["1"], ["2", "4"], ["3"]]);
  });
});
