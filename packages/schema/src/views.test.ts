import { describe, expect, it } from "vitest";
import fixture from "../fixtures/citydb-metadata.json" with { type: "json" };
import { type CityDbMetadata, fromCityDbMetadata } from "./citydb-metadata.ts";
import type { Registry } from "./registry.ts";
import { codelistViews, propertyViews, typeViews } from "./views.ts";

const build = fromCityDbMetadata(fixture as unknown as CityDbMetadata);
if (!build.ok) throw new Error(build.problems.join("\n"));
const registry: Registry = build.registry;

describe("registry views", () => {
  it("lists a class's properties with how they can be edited", () => {
    const views = propertyViews(registry, "bldg:Building");
    expect(views?.find((p) => p.name === "bldg:function")).toMatchObject({
      type: "core:Code",
      editable: "value",
    });
    expect(views?.find((p) => p.name === "core:lod2Solid")?.editable).toBeUndefined();
    expect(propertyViews(registry, "x:Nothing")).toBeUndefined();
  });

  it("names the class each property is declared by", () => {
    const views = propertyViews(registry, "bldg:Building");
    const by = (name: string) => views?.find((p) => p.name === name)?.declaredBy;
    expect(by("bldg:roofType")).toBe("bldg:AbstractBuilding");
    expect(by("con:height")).toBe("con:AbstractConstruction");
    expect(by("core:name")).toBe("core:AbstractObject");
  });

  it("describes data types by value, qualifiers and parts", () => {
    const types = typeViews(registry);
    expect(types.find((t) => t.name === "core:Measure")).toMatchObject({
      valueType: "double",
      qualifiers: [{ name: "uom", valueType: "string" }],
      parts: [],
    });
    expect(types.find((t) => t.name === "core:Code")?.qualifiers).toEqual([
      { name: "codeSpace", valueType: "string", namesCodelist: true },
    ]);
    const height = types.find((t) => t.name === "con:Height");
    expect(height?.mainPart).toBe("con:value");
    expect(height?.valueType).toBeUndefined();
    expect(height?.parts.map((p) => p.name)).toEqual([
      "con:highReference",
      "con:lowReference",
      "con:status",
      "con:value",
    ]);
  });

  it("lists codelists with their entries", () => {
    const lists = codelistViews(registry);
    expect(lists).toHaveLength(3);
    expect(lists[0]?.entries[0]).toEqual({ code: "1000", definition: "habitation" });
  });
});
