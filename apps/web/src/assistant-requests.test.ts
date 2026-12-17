import { describe, expect, it } from "vitest";
import { nextBlank } from "./assistant-requests.tsx";

describe("nextBlank", () => {
  const words = "A [gable] roof, eaves at [9] m.";

  it("finds each blank in turn, brackets included, for typing over", () => {
    expect(nextBlank(words)).toEqual([2, 9]);
    expect(nextBlank(words, 9)).toEqual([25, 28]);
  });

  it("finds none past the last blank, or in words without one", () => {
    expect(nextBlank(words, 28)).toBeUndefined();
    expect(nextBlank("What can you do?")).toBeUndefined();
    expect(nextBlank("An [open bracket")).toBeUndefined();
  });
});
