import { describe, expect, it } from "vitest";
import fixture from "../fixtures/citydb-metadata.json" with { type: "json" };
import { type CityDbMetadata, fromCityDbMetadata } from "./citydb-metadata.ts";
import { editableAs, type PropertyInput, toPropertyRows } from "./property-input.ts";
import { effectiveProperties, type Registry } from "./registry.ts";

const build = fromCityDbMetadata(fixture as unknown as CityDbMetadata);
if (!build.ok) throw new Error(build.problems.join("\n"));
const registry: Registry = build.registry;

const FUNCTION_LIST =
  "http://www.sig3d.org/codelists/standard/building/2.0/_AbstractBuilding_function.xml";

/** Rows for a property of bldg:Building, as the registry declares it. */
function rowsFor(property: string, input: PropertyInput, className = "bldg:Building") {
  const def = effectiveProperties(registry, className)?.find(
    (p) => `${p.namespace}:${p.name}` === property,
  );
  if (def === undefined) throw new Error(`fixture lacks ${property}`);
  return toPropertyRows(registry, def, input);
}

const codes = (input: PropertyInput, property = "bldg:function") =>
  rowsFor(property, input).problems.map((p) => p.code);

describe("toPropertyRows", () => {
  it("stores a code and its code space in the columns its data type names", () => {
    expect(
      rowsFor("bldg:function", {
        type: "core:Code",
        value: "1000",
        qualifiers: { codeSpace: FUNCTION_LIST },
      }),
    ).toEqual({
      rows: {
        namespace: "bldg",
        name: "function",
        type: "core:Code",
        columns: { val_string: "1000", val_codespace: FUNCTION_LIST },
        children: [],
      },
      problems: [],
    });
  });

  it("nests the parts of a complex type", () => {
    const { rows, problems } = rowsFor("con:height", {
      type: "con:Height",
      children: [
        { name: "con:value", type: "core:Measure", value: 8.5, qualifiers: { uom: "m" } },
        { name: "con:status", type: "core:String", value: "measured" },
      ],
    });
    expect(problems).toEqual([]);
    expect(rows.columns).toEqual({});
    expect(rows.children).toEqual([
      {
        namespace: "con",
        name: "value",
        type: "core:Measure",
        columns: { val_double: 8.5, val_uom: "m" },
        children: [],
      },
      {
        namespace: "con",
        name: "status",
        type: "core:String",
        columns: { val_string: "measured" },
        children: [],
      },
    ]);
  });

  it("keeps a part without a join in its owner's row, as citydb-tool does", () => {
    const { rows, problems } = rowsFor("core:externalReference", {
      type: "core:ExternalReference",
      qualifiers: { informationSystem: "https://alkis.example" },
      children: [{ name: "core:targetResource", type: "core:URI", value: "urn:cadastre:4711" }],
    });
    expect(problems).toEqual([]);
    expect(rows).toEqual({
      namespace: "core",
      name: "externalReference",
      type: "core:ExternalReference",
      columns: { val_uri: "urn:cadastre:4711", val_codespace: "https://alkis.example" },
      children: [],
    });
  });

  it("requires the main part of a complex type", () => {
    expect(
      codes(
        { type: "con:Height", children: [{ name: "con:status", type: "core:String", value: "x" }] },
        "con:height",
      ),
    ).toEqual(["missing-value"]);
  });

  it("rejects a data type that is not the declared one or a subtype of it", () => {
    expect(codes({ type: "core:Integer", value: 3 })).toEqual(["wrong-type"]);
    expect(codes({ type: "core:Nope", value: "x" })).toEqual(["unknown-type"]);
  });

  it("rejects values that do not fit the data type", () => {
    expect(codes({ type: "core:Code", value: 1000 })).toEqual(["invalid-value"]);
    expect(codes({ type: "core:Code" })).toEqual(["missing-value"]);
    expect(codes({ type: "core:Code", value: "" })).toEqual(["missing-value"]);
    expect(
      codes(
        {
          type: "con:Height",
          children: [{ name: "con:value", type: "core:Measure", value: Number.NaN }],
        },
        "con:height",
      ),
    ).toEqual(["invalid-value"]);
  });

  it("rejects qualifiers and parts the data type does not have", () => {
    expect(codes({ type: "core:Code", value: "1000", qualifiers: { uom: "m" } })).toEqual([
      "unknown-qualifier",
    ]);
    expect(
      codes(
        {
          type: "con:Height",
          value: 3,
          children: [
            { name: "con:value", type: "core:Measure", value: 3 },
            { name: "con:colour", type: "core:String", value: "red" },
          ],
        },
        "con:height",
      ),
    ).toEqual(["unexpected-value", "unknown-child"]);
  });

  it("refuses geometry, feature and FEATURE-column properties", () => {
    expect(codes({ type: "core:GeometryProperty" }, "core:lod2Solid")).toEqual(["not-editable"]);
    expect(codes({ type: "core:FeatureProperty" }, "core:boundary")).toEqual(["not-editable"]);
    expect(codes({ type: "core:String", value: "x" }, "core:identifier")).toEqual(["not-editable"]);
  });

  it("writes a group member as a relates reference by objectid, and needs the objectid", () => {
    const member = (value?: string) =>
      rowsFor(
        "grp:groupMember",
        {
          type: "grp:Role",
          children: [
            { name: "grp:groupMember", type: "core:FeatureProperty", ...(value && { value }) },
            { name: "grp:role", type: "core:String", value: "landmark" },
          ],
        },
        "grp:CityObjectGroup",
      );
    const { rows, problems } = member("B1");
    expect(problems).toEqual([]);
    expect(rows.children[0]).toMatchObject({
      name: "groupMember",
      columns: { val_relation_type: 0 },
      reference: "B1",
    });
    expect(rows.children[1]).toMatchObject({ name: "role", columns: { val_string: "landmark" } });
    expect(member().problems.map((p) => p.code)).toEqual(["missing-value"]);
  });
});

describe("editableAs", () => {
  const editable = (property: string) => {
    const def = effectiveProperties(registry, "bldg:Building")?.find(
      (p) => `${p.namespace}:${p.name}` === property,
    );
    if (def === undefined) throw new Error(`fixture lacks ${property}`);
    return editableAs(registry, def);
  };

  it("tells values, parts and what cannot be entered apart", () => {
    expect(editable("bldg:function")).toBe("value");
    expect(editable("con:height")).toBe("parts");
    expect(editable("core:lod2Solid")).toBeUndefined();
    expect(editable("core:boundary")).toBeUndefined();
    expect(editable("core:identifier")).toBeUndefined();
    const member = effectiveProperties(registry, "grp:CityObjectGroup")?.find(
      (p) => p.name === "groupMember",
    );
    // Members are edited by the group tool, not as values.
    expect(member && editableAs(registry, member)).toBeUndefined();
  });
});
