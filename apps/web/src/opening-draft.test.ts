import { describe, expect, it } from "vitest";
import { blank, repeatsOf, sizedDraft } from "./opening-draft.ts";

describe("an opening's typed fields", () => {
  it("start empty, or with the size last given to the kind", () => {
    expect(sizedDraft(blank("window", "w1"))).toBe(false);
    expect(sizedDraft(blank("window", "w1", { width: "1.2", height: "1.4" }))).toBe(true);
  });

  it("repeat it once unless a count and a distance are typed", () => {
    const typed = blank("window", "w1");
    expect(repeatsOf(typed)).toMatchObject({ ok: true, across: { count: 1 }, up: { count: 1 } });
    expect(repeatsOf({ ...typed, across: "3", acrossEvery: "2.5" })).toMatchObject({
      ok: true,
      across: { count: 3, every: 2.5 },
    });
    expect(repeatsOf({ ...typed, across: "3" })).toMatchObject({ ok: false });
  });
});
