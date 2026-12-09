import { type CityDbMetadata, fromCityDbMetadata } from "@epsq/schema";
import { describe, expect, it } from "vitest";
import fixture from "../../schema/fixtures/citydb-metadata.json" with { type: "json" };
import { type ChangeClassParams, classChange, classChoices } from "./class-change.ts";
import { classChangeConflict, collectEdits, parseOperation } from "./operations.ts";
import { compensation } from "./undo.ts";

const build = fromCityDbMetadata(fixture as unknown as CityDbMetadata);
if (!build.ok) throw new Error(build.problems.join("\n"));
const { registry } = build;
const change: ChangeClassParams = {
  objectid: "B1",
  baseVersion: 7,
  className: "brid:Bridge",
  newObjectid: "N1",
  dropped: ["bldg:function"],
};
const op = (name: string, params: object) => ({ name, params: { ...params } });
const building = {
  objectid: "B1",
  className: "bldg:Building",
  properties: ["bldg:function", "bldg:roofType", "con:height", "core:name", "gen:Quelle"],
  contains: [{ property: "core:boundary", count: 9 }],
};

describe("classChoices", () => {
  it("offers a construction every other concrete top-level construction", () => {
    expect(classChoices(registry, "bldg:Building")).toEqual([
      "brid:Bridge",
      "con:OtherConstruction",
      "tun:Tunnel",
    ]);
  });

  it("offers nothing to a feature that is not a top-level construction", () => {
    expect(classChoices(registry, "tran:Road")).toEqual([]);
    expect(classChoices(registry, "bldg:BuildingPart")).toEqual([]);
  });
});

describe("classChange", () => {
  it("drops what the old class declares and the new one lacks, and keeps the rest", () => {
    const result = classChange(registry, building, "brid:Bridge");
    expect(result).toEqual({ ok: true, value: { dropped: ["bldg:function", "bldg:roofType"] } });
  });

  it("refuses a feature that contains features the new class cannot hold", () => {
    const withParts = {
      ...building,
      contains: [...building.contains, { property: "bldg:buildingPart", count: 2 }],
    };
    const result = classChange(registry, withParts, "brid:Bridge");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("(2)");
  });

  it("refuses a class that is not a construction", () => {
    const result = classChange(registry, building, "tran:Road");
    expect(result.ok).toBe(false);
  });
});

describe("change-feature-class", () => {
  it("parses with all its parameters and refuses a new objectid equal to the old", () => {
    expect(parseOperation("change-feature-class", change)).toEqual({
      ok: true,
      value: { name: "change-feature-class", params: change },
    });
    const same = parseOperation("change-feature-class", { ...change, newObjectid: "B1" });
    expect(same.ok).toBe(false);
  });

  it("stays alone on its feature", () => {
    const edit = op("set-property", { objectids: ["B1"], property: "core:name", values: [] });
    const parsedEdit = parseOperation(edit.name, edit.params);
    const parsedChange = parseOperation("change-feature-class", change);
    if (!parsedEdit.ok || !parsedChange.ok) throw new Error("fixture does not parse");
    expect(classChangeConflict([edit], parsedChange.value)).toBeDefined();
    expect(classChangeConflict([op("change-feature-class", change)], parsedEdit.value)).toContain(
      "B1",
    );
    expect(classChangeConflict([], parsedChange.value)).toBeUndefined();
  });

  it("is undone by dropping it, or by the earlier change it replaced", () => {
    const parsed = parseOperation("change-feature-class", change);
    if (!parsed.ok) throw new Error("fixture does not parse");
    expect(compensation([], parsed.value)).toEqual([
      { name: "revert-class-change", params: { objectid: "B1" } },
    ]);
    const earlier = { ...change, className: "tun:Tunnel" };
    expect(compensation([op("change-feature-class", earlier)], parsed.value)).toEqual([
      { name: "change-feature-class", params: earlier },
    ]);
  });

  it("leaves attribute edits alone", () => {
    expect(collectEdits([op("change-feature-class", change)]).size).toBe(0);
  });
});
