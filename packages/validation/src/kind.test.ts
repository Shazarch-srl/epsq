import type { Vec3 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { invalidRing } from "./geometry/invalid-ring.ts";
import { kindOf } from "./kind.ts";
import { importLeftOut } from "./provenance/import-left-out.ts";
import type { Finding } from "./rule.ts";

/** The finding of the ring rule on a feature with one broken polygon. */
const broken = (objectid: string, exterior: Vec3[]): Finding => {
  const [finding] = invalidRing.check(
    { objectid, polygons: [{ id: `${objectid}-1`, exterior }] },
    invalidRing.defaults,
  );
  if (finding === undefined) throw new Error("fixture");
  return finding;
};
const sliver: Vec3[] = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 0, 0],
];
const crossed: Vec3[] = [
  [0, 0, 0],
  [1, 1, 0],
  [1, 0, 0],
  [0, 1, 0],
];

describe("the kind of a finding", () => {
  it("is the same for the same problem on other features and surfaces", () => {
    expect(kindOf(broken("a", sliver))).toBe(kindOf(broken("b", sliver)));
  });

  it("tells apart problems one rule reports", () => {
    expect(kindOf(broken("a", sliver))).not.toBe(kindOf(broken("a", crossed)));
  });

  it("tells a missing property from another", () => {
    const missing = (property: string): Finding => ({
      ruleId: "completeness.required-property",
      ruleVersion: 1,
      severity: "warning",
      objectid: "a",
      message: "",
      details: { property, profile: "p@1" },
    });
    expect(kindOf(missing("bldg:function"))).not.toBe(kindOf(missing("con:height")));
  });

  it("tells a defect the change makes from one already in the data", () => {
    const made = broken("a", sliver);
    const kept: Finding = { ...made, details: { ...made.details, alreadyThere: true } };
    expect(kindOf(made)).not.toBe(kindOf(kept));
  });

  it("is each finding's own where a rule's findings are judged one by one", () => {
    const left = (what: string): Finding => ({
      ruleId: importLeftOut.id,
      ruleVersion: 1,
      severity: "warning",
      message: "",
      details: { what, why: "EPSq does not write it yet", count: 1, features: [] },
    });
    expect(kindOf(left("core:address"))).not.toBe(kindOf(left("app:appearanceMember")));
  });
});
