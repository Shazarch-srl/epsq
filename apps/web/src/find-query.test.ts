import { describe, expect, it } from "vitest";
import { activeFilters, attributeLabel, findQuery, NO_FILTERS, opsFor } from "./find-query.ts";

const VIEW = [0, 0, 800, 800] as const;

describe("findQuery", () => {
  it("is undefined when nothing narrows the search, so the tree shows", () => {
    expect(findQuery("  ", NO_FILTERS, VIEW)).toBeUndefined();
    expect(
      findQuery("", { ...NO_FILTERS, conditions: [{ property: "", op: "=", value: "" }] }, VIEW),
    ).toBeUndefined();
  });

  it("combines text, class, complete conditions and the view's box", () => {
    const query = findQuery(
      " DEBE ",
      {
        className: "bldg:Building",
        conditions: [
          { property: "bldg:function", op: "=", value: " 31001_1010 " },
          { property: "bldg:roofType", op: "missing", value: "stale" },
          { property: "con:height/con:value", op: ">", value: "" },
        ],
        inView: true,
      },
      VIEW,
    );
    expect(query).toEqual({
      className: "bldg:Building",
      text: "DEBE",
      where: [
        { property: "bldg:function", op: "=", value: "31001_1010" },
        { property: "bldg:roofType", op: "missing" },
      ],
      area: { bbox: VIEW },
    });
  });

  it("waits for the view's box before searching in the view", () => {
    expect(findQuery("", { ...NO_FILTERS, inView: true }, undefined)).toBeUndefined();
    expect(findQuery("", { ...NO_FILTERS, inView: true }, VIEW)).toEqual({ area: { bbox: VIEW } });
  });
});

describe("Find panel helpers", () => {
  it("counts only the filters that narrow the search", () => {
    expect(activeFilters(NO_FILTERS)).toBe(0);
    expect(
      activeFilters({
        className: "bldg:Building",
        conditions: [
          { property: "bldg:function", op: "contains", value: "10" },
          { property: "bldg:function", op: "=", value: "" },
        ],
        inView: true,
      }),
    ).toBe(3);
  });

  it("compares numbers by size and text by containing", () => {
    const number = { property: "con:height/con:value", features: 3, numeric: true };
    expect(opsFor(number)).toContain(">=");
    expect(opsFor(number)).not.toContain("contains");
    expect(opsFor({ ...number, numeric: false })).toContain("contains");
    expect(opsFor(undefined)).not.toContain("<");
  });

  it("names a part of a property after the property", () => {
    expect(attributeLabel("con:height/con:value")).toBe("Height › Value");
  });
});
