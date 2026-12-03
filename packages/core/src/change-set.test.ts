import { describe, expect, it } from "vitest";
import {
  addSource,
  appendOperation,
  type ChangeSet,
  commit,
  createChangeSet,
  markValidated,
  reject,
} from "./change-set.ts";
import type { Agent } from "./provenance.ts";
import type { Result } from "./result.ts";

const now = new Date("2026-12-03T10:00:00Z");
const person: Agent = { id: "p1", kind: "person", name: "Ada Surveyor" };
const llm: Agent = {
  id: "a1",
  kind: "llm",
  name: "Assistant",
  model: { provider: "example", id: "model-1" },
};
const setHeight = {
  name: "setProperty",
  params: { property: "measuredHeight", value: 12.4 },
  agentId: "p1",
};

function value<T, E>(result: Result<T, E>): T {
  if (!result.ok) throw new Error(`Expected ok, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function draft(): ChangeSet {
  return value(
    createChangeSet({ id: "cs1", intent: "Update heights, block 12", authorId: "p1" }, now),
  );
}

function readyToCommit(): ChangeSet {
  const withSource = value(addSource(draft(), "src1"));
  const withOperation = value(appendOperation(withSource, setHeight, now));
  return value(markValidated(withOperation, 0));
}

describe("createChangeSet", () => {
  it("requires an intent", () => {
    expect(createChangeSet({ id: "cs1", intent: "  ", authorId: "p1" }, now)).toEqual({
      ok: false,
      error: { code: "empty-intent" },
    });
  });
});

describe("appendOperation", () => {
  it("numbers operations in order and stamps the time", () => {
    const once = value(appendOperation(draft(), setHeight, now));
    const twice = value(appendOperation(once, setHeight, now));
    expect(twice.operations.map((o) => o.seq)).toEqual([1, 2]);
    expect(twice.operations[0]?.at).toBe("2026-12-03T10:00:00.000Z");
  });

  it("reopens a validated change set as draft", () => {
    expect(value(appendOperation(readyToCommit(), setHeight, now)).status).toBe("draft");
  });

  it("refuses frozen change sets", () => {
    const committed = value(commit(readyToCommit(), person, now));
    expect(appendOperation(committed, setHeight, now)).toEqual({
      ok: false,
      error: { code: "frozen", status: "committed" },
    });
  });
});

describe("addSource", () => {
  it("is idempotent and reopens a validated change set when the source is new", () => {
    const validated = readyToCommit();
    expect(value(addSource(validated, "src1"))).toBe(validated);
    expect(value(addSource(validated, "src2"))).toMatchObject({
      status: "draft",
      sourceIds: ["src1", "src2"],
    });
  });
});

describe("markValidated", () => {
  it("refuses while blocking findings remain", () => {
    const withOperation = value(appendOperation(draft(), setHeight, now));
    expect(markValidated(withOperation, 2)).toEqual({
      ok: false,
      error: { code: "blocking-findings", count: 2 },
    });
  });
});

describe("commit", () => {
  it("records committer and time", () => {
    const committed = value(commit(readyToCommit(), person, now));
    expect(committed).toMatchObject({ status: "committed", committedBy: "p1" });
  });

  it("refuses non-person committers", () => {
    expect(commit(readyToCommit(), llm, now)).toEqual({
      ok: false,
      error: { code: "committer-not-person", kind: "llm" },
    });
  });

  it("requires at least one source", () => {
    const noSource = value(markValidated(value(appendOperation(draft(), setHeight, now)), 0));
    expect(commit(noSource, person, now)).toEqual({ ok: false, error: { code: "no-sources" } });
  });

  it("requires validation first", () => {
    expect(commit(draft(), person, now)).toEqual({
      ok: false,
      error: { code: "not-validated", status: "draft" },
    });
  });
});

describe("reject", () => {
  it("freezes the change set", () => {
    const rejected = value(reject(draft()));
    expect(addSource(rejected, "src1")).toEqual({
      ok: false,
      error: { code: "frozen", status: "rejected" },
    });
  });
});
