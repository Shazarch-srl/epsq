import { describe, expect, it } from "vitest";
import { parseCase, toSteps } from "./case.ts";

describe("parseCase", () => {
  it("reads the title, summary and tutorial", () => {
    expect(
      parseCase({ title: " The case ", summary: "Bring it up to date.", tutorial: "docs/t.md" }),
    ).toEqual({
      ok: true,
      value: { title: "The case", summary: "Bring it up to date.", tutorial: "docs/t.md" },
    });
  });

  it("reads the guide's page where the case ships one", () => {
    const value = { title: "The case", summary: "Do it.", tutorial: "docs/t.md", guide: "a.html" };
    expect(parseCase(value)).toEqual({ ok: true, value });
  });

  it("refuses a case.json without one of them", () => {
    expect(parseCase({ title: "The case", summary: "", tutorial: "docs/t.md" }).ok).toBe(false);
    expect(parseCase(null).ok).toBe(false);
  });
});

describe("toSteps", () => {
  it("reads done and to do from the check's rows", () => {
    expect(
      toSteps([
        { "#": 1, Step: "Loaded", Status: "done" },
        { "#": 2, Step: "Corrected", Status: "to do" },
      ]),
    ).toEqual([
      { step: "Loaded", done: true },
      { step: "Corrected", done: false },
    ]);
  });
});
