import { describe, expect, it } from "vitest";
import { type Step, selectionOffer } from "./ask.tsx";

const checked: Step = {
  tool: "check",
  ok: true,
  checked: { features: 763, withFindings: 102, flagged: { objectids: ["B1", "B2"] } },
};

describe("selectionOffer", () => {
  it("offers to select what a check found something in", () => {
    expect(selectionOffer(checked, false)).toEqual({
      query: { objectids: ["B1", "B2"] },
      label: "Select the 102 with findings",
    });
  });

  it("offers nothing for a check when the model selected already", () => {
    expect(selectionOffer(checked, true)).toBeUndefined();
  });

  it("offers nothing for a check that found nothing", () => {
    const clean: Step = { tool: "check", ok: true, checked: { features: 4, withFindings: 0 } };
    expect(selectionOffer(clean, false)).toBeUndefined();
  });

  it("offers to select again what the model selected", () => {
    const step: Step = {
      tool: "select",
      ok: true,
      selected: { total: 3, query: { className: "bldg:Building" } },
    };
    expect(selectionOffer(step, true)?.label).toBe("Select them again");
  });

  it("offers every feature a search found", () => {
    const step: Step = {
      tool: "find",
      ok: true,
      found: { total: 763, query: { className: "bldg:Building" } },
    };
    expect(selectionOffer(step, false)?.label).toBe("Select all 763");
  });
});
