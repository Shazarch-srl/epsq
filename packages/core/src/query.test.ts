import { createRegistry } from "@epsq/schema";
import { describe, expect, it } from "vitest";
import { parseFeatureGrouping, parseFeatureQuery } from "./query.ts";

const built = createRegistry({
  classes: [{ name: "bldg:Building", isAbstract: false, isTopLevel: true, properties: [] }],
});
if (!built.ok) throw new Error("fixture registry");
const parse = (input: unknown) => parseFeatureQuery(input, built.registry);

describe("parseFeatureQuery", () => {
  it("accepts every criterion together and drops empty ones", () => {
    const query = {
      className: "bldg:Building",
      text: " DEBE ",
      where: [
        { property: "bldg:function", op: "=", value: "31001_1010" },
        { property: "con:height/con:value", op: ">", value: "20" },
        { property: "bldg:roofType", op: "missing", value: "ignored" },
      ],
      area: { bbox: [0, 0, 10, 10] },
    };
    expect(parse(query)).toEqual({
      ok: true,
      value: {
        ...query,
        text: "DEBE",
        where: [query.where[0], query.where[1], { property: "bldg:roofType", op: "missing" }],
      },
    });
    expect(parse({ text: "  ", where: [], objectids: [] })).toEqual({ ok: true, value: {} });
  });

  it("accepts features named by objectid, each once", () => {
    expect(parse({ objectids: ["B1", "B2", "B1"] })).toEqual({
      ok: true,
      value: { objectids: ["B1", "B2"] },
    });
  });

  it("accepts conditions on a measure, a number given as text too", () => {
    expect(parse({ measures: [{ measure: "volume", op: ">", value: "1000" }] })).toEqual({
      ok: true,
      value: { measures: [{ measure: "volume", op: ">", value: 1000 }] },
    });
  });

  it("accepts a ring as the area", () => {
    const ring = [
      [0, 0],
      [5, 0],
      [0, 5],
    ];
    expect(parse({ area: { ring } })).toEqual({ ok: true, value: { area: { ring } } });
  });

  it.each([
    [[], /object/],
    [{ className: "bldg:Bridge" }, /registered class/],
    [{ text: 3 }, /text/],
    [{ objectids: "B1" }, /objectids/],
    [{ objectids: [""] }, /objectids/],
    [{ objectids: Array.from({ length: 1001 }, (_, i) => `B${i}`) }, /at most 1000/],
    [{ where: {} }, /list/],
    [{ where: [{ property: "function", op: "=", value: "1" }] }, /qualified/],
    [{ where: [{ property: "a:b/c:d/e:f", op: "present" }] }, /qualified/],
    [{ where: [{ property: "a:b", op: "like", value: "1" }] }, /op must be/],
    [{ where: [{ property: "a:b", op: "=" }] }, /needs a value/],
    [{ where: [{ property: "a:b", op: ">", value: "tall" }] }, /not one/],
    [{ measures: [{ measure: "mass", op: ">", value: 1 }] }, /measure must be/],
    [{ measures: [{ measure: "volume", op: "=", value: 1 }] }, /compares with/],
    [{ measures: [{ measure: "volume", op: ">", value: "big" }] }, /needs a number/],
    [{ area: { bbox: [10, 0, 0, 10] } }, /area/],
    [
      {
        area: {
          ring: [
            [0, 0],
            [1, 1],
          ],
        },
      },
      /area/,
    ],
  ])("refuses %j", (input, message) => {
    const parsed = parse(input);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toMatch(message);
  });
});

describe("parseFeatureGrouping", () => {
  it("groups by class or by a property, and sums a property or part", () => {
    expect(parseFeatureGrouping({})).toEqual({ ok: true, value: {} });
    expect(parseFeatureGrouping({ by: "class" })).toEqual({ ok: true, value: { by: "class" } });
    expect(parseFeatureGrouping({ by: "bldg:function", of: "con:height/con:value" })).toEqual({
      ok: true,
      value: { by: { property: "bldg:function" }, of: "con:height/con:value" },
    });
  });

  it("refuses a grouping by anything but class or a qualified property", () => {
    expect(parseFeatureGrouping({ by: "function" })).toMatchObject({ ok: false });
    expect(parseFeatureGrouping({ of: 3 })).toMatchObject({ ok: false, error: /^of is/ });
  });
});
