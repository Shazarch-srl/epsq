import { describe, expect, it } from "vitest";
import { stepBack, stepForward, withStep } from "./tool-history.ts";

const none = { past: [], future: [], open: undefined };

describe("a tool's steps", () => {
  it("give back the state before the last change, and then the change again", () => {
    const steps = withStep(none, "6 m", "eaves");
    const back = stepBack(steps, "7 m");
    expect(back?.to).toBe("6 m");
    const again = stepForward(back?.steps ?? none, "6 m");
    expect(again?.to).toBe("7 m");
    expect(again?.steps.past).toEqual(["6 m"]);
  });

  it("merge the same change repeated, such as a height while it is dragged", () => {
    const steps = withStep(withStep(none, "6 m", "eaves"), "6.4 m", "eaves");
    expect(steps.past).toEqual(["6 m"]);
  });

  it("keep two changes of different things apart", () => {
    const steps = withStep(withStep(none, "a", "eaves"), "b", "ridge");
    expect(steps.past).toEqual(["a", "b"]);
  });

  it("forget what was taken back once something else changes", () => {
    const back = stepBack(withStep(none, "a"), "b");
    expect(withStep(back?.steps ?? none, "a").future).toEqual([]);
  });

  it("have nothing to give back before the first change", () => {
    expect(stepBack(none, "a")).toBeUndefined();
    expect(stepForward(none, "a")).toBeUndefined();
  });
});
