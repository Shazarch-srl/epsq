import type { ChangeSet } from "@epsq/core";
import { describe, expect, it } from "vitest";
import type { ChangeSetView } from "../editing.ts";
import { summary } from "./tool.ts";

const changeSet: ChangeSet = {
  id: "c1",
  status: "draft",
  intent: "Import",
  authorId: "p1",
  createdAt: "2026-12-24T10:00:00.000Z",
  sourceIds: [],
  operations: [],
};
type Listed = ChangeSetView["findings"][number];
const finding = (id: number, more: Partial<Listed> = {}): Listed => ({
  id: String(id),
  kind: "no-area",
  ruleId: "geometry.invalid-ring",
  ruleVersion: 1,
  severity: "error",
  objectid: `room-${id}`,
  message: `Surface ${id} has no area.`,
  details: {},
  status: "open",
  detectedAt: "2026-12-24T10:00:00.000Z",
  waivable: true,
  blocking: true,
  ...more,
});
const read = (findings: readonly Listed[]) => summary({ changeSet, findings }, "Ada").findings;

describe("a draft's findings as a model reads them", () => {
  it("are given in full when each is its own problem", () => {
    expect(read([finding(1), finding(2, { kind: "folded" })])).toEqual(
      [1, 2].map((id) => ({
        rule: "geometry.invalid-ring",
        severity: "error",
        message: `Surface ${id} has no area.`,
        objectid: `room-${id}`,
        blocking: true,
      })),
    );
  });

  it("are one entry with a count and the first features when they are the same problem", () => {
    const [entry, ...others] = read(Array.from({ length: 3000 }, (_, i) => finding(i)));
    expect(others).toEqual([]);
    expect(entry).toMatchObject({ message: "Surface 0 has no area.", count: 3000, features: 3000 });
    expect(entry?.objectids).toHaveLength(20);
  });

  it("no longer block once a person accepted them, and say why", () => {
    const accepted = finding(1, { status: "waived", waiverReason: "As delivered" });
    const checked = finding(3, { status: "waived", waiverReason: "Checked on site" });
    expect(read([accepted, finding(2), checked])).toMatchObject([
      { blocking: false, accepted: "As delivered" },
      { blocking: true },
      { blocking: false, accepted: "Checked on site" },
    ]);
  });
});
