import type { PGlite } from "@electric-sql/pglite";
import { appendOperation, type ChangeSet, createChangeSet } from "@gromatica/core";
import { beforeEach, describe, expect, it } from "vitest";
import {
  findOrCreatePerson,
  insertChangeSet,
  insertOperation,
  insertSource,
  linkSource,
  listChangeSets,
  listFindings,
  listSources,
  loadChangeSet,
  replaceFindings,
  setChangeSetStatus,
  waiveFinding,
} from "./ledger.ts";
import { migrated } from "./test-support.ts";

const now = new Date("2026-12-03T10:00:00Z");
const later = new Date("2026-12-03T11:00:00Z");
const CS = "00000000-0000-0000-0000-0000000000c1";

let db: PGlite;
beforeEach(async () => {
  db = await migrated();
});

async function draft(): Promise<ChangeSet> {
  const ada = await findOrCreatePerson(db, "Ada");
  const created = createChangeSet({ id: CS, intent: "Fix functions", authorId: ada.id }, now);
  if (!created.ok) throw new Error("fixture");
  await insertChangeSet(db, created.value);
  return created.value;
}

describe("findOrCreatePerson", () => {
  it("registers a person once and finds them afterwards", async () => {
    const first = await findOrCreatePerson(db, "Ada");
    const again = await findOrCreatePerson(db, "Ada");
    expect(again).toEqual(first);
    expect(first).toMatchObject({ kind: "person", name: "Ada" });
  });
});

describe("sources", () => {
  it("stores and lists sources with their optional details", async () => {
    const source = await insertSource(db, {
      kind: "survey",
      title: "Roof survey 2026",
      capturedAt: "2026-11-02T00:00:00.000Z",
      accuracyMeters: 0.05,
    });
    expect(source).toEqual({
      id: source.id,
      kind: "survey",
      title: "Roof survey 2026",
      capturedAt: "2026-11-02T00:00:00.000Z",
      accuracyMeters: 0.05,
    });
    expect(await listSources(db)).toEqual([source]);
  });
});

describe("change sets", () => {
  it("round-trips a change set with its sources and journal", async () => {
    const cs = await draft();
    const source = await insertSource(db, { kind: "manual", title: "Site visit" });
    await linkSource(db, CS, source.id);
    await linkSource(db, CS, source.id);
    const appended = appendOperation(
      cs,
      { name: "set-property", params: { objectids: ["b1"] }, agentId: cs.authorId },
      later,
    );
    if (!appended.ok) throw new Error("fixture");
    const operation = appended.value.operations[0];
    if (operation === undefined) throw new Error("fixture");
    await insertOperation(db, CS, operation);

    expect(await loadChangeSet(db, CS)).toEqual({
      ...cs,
      sourceIds: [source.id],
      operations: [operation],
    });
    expect(await listChangeSets(db, "draft")).toMatchObject([
      { id: CS, intent: "Fix functions", authorName: "Ada", operationCount: 1 },
    ]);
    expect(await listChangeSets(db, "committed")).toEqual([]);
  });

  it("is undefined for an unknown id", async () => {
    expect(await loadChangeSet(db, "00000000-0000-0000-0000-000000000000")).toBeUndefined();
  });

  it("refuses operations once validated, as the core does", async () => {
    const cs = await draft();
    await setChangeSetStatus(db, CS, "validated");
    await expect(
      insertOperation(db, CS, {
        seq: 1,
        name: "x",
        params: {},
        agentId: cs.authorId,
        at: now.toISOString(),
      }),
    ).rejects.toThrow(/not a draft/);
  });
});

describe("findings", () => {
  const finding = (ruleId: string, severity: "error" | "warning") => ({
    ruleId,
    ruleVersion: 1,
    severity,
    objectid: "b1",
    message: `${ruleId} message`,
    details: { property: "bldg:function" },
  });

  it("keeps only the latest run open, errors first", async () => {
    await draft();
    await replaceFindings(db, CS, [finding("semantic.a", "error")], now);
    await replaceFindings(
      db,
      CS,
      [finding("semantic.b", "warning"), finding("semantic.c", "error")],
      later,
    );
    expect((await listFindings(db, CS)).map((f) => [f.ruleId, f.status])).toEqual([
      ["semantic.c", "open"],
      ["semantic.b", "open"],
    ]);
  });

  it("lets a person waive an open finding once, and keeps it across runs", async () => {
    const cs = await draft();
    await replaceFindings(db, CS, [finding("semantic.b", "warning")], now);
    const [open] = await listFindings(db, CS);
    if (open === undefined) throw new Error("fixture");
    expect(await waiveFinding(db, open.id, "Known exception", cs.authorId, later)).toBe(true);
    expect(await waiveFinding(db, open.id, "Again", cs.authorId, later)).toBe(false);
    await replaceFindings(db, CS, [], later);
    expect(await listFindings(db, CS)).toMatchObject([
      { ruleId: "semantic.b", status: "waived", waiverReason: "Known exception" },
    ]);
  });
});
