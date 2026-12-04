import { describe, expect, it } from "vitest";
import { changedSinceOpened, overlappingDraft } from "./concurrent-edits.ts";

describe("concurrency.overlapping-draft", () => {
  const other = {
    id: "cs-2",
    intent: "Fix roofs",
    author: "Bea",
    objectids: new Set(["B1", "B9"]),
  };

  it("warns per feature another open change set also touches", () => {
    const findings = overlappingDraft.check(
      { objectids: new Set(["B1", "B2"]), others: [other] },
      {},
    );
    expect(findings).toEqual([
      expect.objectContaining({
        objectid: "B1",
        severity: "warning",
        details: { changeSetId: "cs-2" },
      }),
    ]);
    expect(findings[0]?.message).toMatch(/Bea is also changing B1 in “Fix roofs”/);
  });

  it("is quiet when nothing overlaps", () => {
    expect(overlappingDraft.check({ objectids: new Set(["B2"]), others: [other] }, {})).toEqual([]);
  });
});

describe("concurrency.changed-since-opened", () => {
  it("warns about features committed by others after the change set was opened", () => {
    const findings = changedSinceOpened.check(
      {
        openedAt: "2026-12-04T10:00:00Z",
        currentSince: new Map([
          ["B1", "2026-12-04T11:00:00Z"],
          ["B2", "2026-12-01T09:00:00Z"],
        ]),
      },
      {},
    );
    expect(findings.map((f) => f.objectid)).toEqual(["B1"]);
    expect(findings[0]?.details).toEqual({ currentSince: "2026-12-04T11:00:00Z" });
  });
});
