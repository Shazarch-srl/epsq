import type { FeatureSummary } from "@epsq/core";
import { type CityDbMetadata, fromCityDbMetadata, type Registry } from "@epsq/schema";
import { describe, expect, it } from "vitest";
import fixture from "../../schema/fixtures/citydb-metadata.json" with { type: "json" };
import { interpretProperties, type PropertyRow } from "./interpret.ts";

function registry(): Registry {
  const build = fromCityDbMetadata(fixture as unknown as CityDbMetadata);
  if (!build.ok) throw new Error(build.problems.join("\n"));
  return build.registry;
}

const empty = {
  parent_id: null,
  val_feature_id: null,
  val_relation_type: null,
} as const;

// Rows as 3DCityDB 5.1.4 stores an imported LoD2 building (citydb-tool import).
const rows: PropertyRow[] = [
  {
    ...empty,
    id: 1,
    namespace: "core",
    name: "name",
    type_name: "core:Code",
    val_string: "DEBY_LOD2_5744682",
  },
  {
    ...empty,
    id: 3,
    namespace: "gen",
    name: "StandLK",
    type_name: "core:String",
    val_string: "2014-07-28",
  },
  { ...empty, id: 5, namespace: "con", name: "height", type_name: "con:Height" },
  {
    ...empty,
    id: 6,
    parent_id: 5,
    namespace: "con",
    name: "value",
    type_name: "core:Measure",
    val_double: 8.55,
    val_uom: "urn:adv:uom:m",
  },
  {
    ...empty,
    id: 7,
    parent_id: 5,
    namespace: "con",
    name: "status",
    type_name: "core:String",
    val_string: "measured",
  },
  {
    ...empty,
    id: 11,
    namespace: "bldg",
    name: "roofType",
    type_name: "core:Code",
    val_string: "3100",
  },
  {
    ...empty,
    id: 14,
    namespace: "bldg",
    name: "function",
    type_name: "core:Code",
    val_string: "1000",
    val_codespace:
      "http://www.sig3d.org/codelists/standard/building/2.0/_AbstractBuilding_function.xml",
  },
  {
    ...empty,
    id: 12,
    namespace: "core",
    name: "lod2Solid",
    type_name: "core:GeometryProperty",
    val_geometry_id: 1,
    val_lod: "2",
  },
  {
    ...empty,
    id: 13,
    namespace: "core",
    name: "boundary",
    type_name: "core:FeatureProperty",
    val_feature_id: 2,
    val_relation_type: 1,
  },
  {
    ...empty,
    id: 35,
    namespace: "bldg",
    name: "address",
    type_name: "core:AddressProperty",
    val_address_id: 1,
  },
];
const roof: FeatureSummary = { id: 2, objectid: "ID_7d0b", className: "con:RoofSurface" };

const interpret = () =>
  interpretProperties(registry(), "bldg:Building", rows, new Map([[2, roof]]));
const byName = (name: string) => interpret().find((p) => p.name === name);

describe("interpretProperties", () => {
  it("reads values from the column the data type declares", () => {
    expect(byName("core:name")).toMatchObject({ value: "DEBY_LOD2_5744682", type: "core:Code" });
    expect(byName("bldg:roofType")?.value).toBe("3100");
  });

  it("nests child properties and keeps qualifiers such as units", () => {
    const height = byName("con:height");
    expect(height?.children.map((c) => c.name)).toEqual(["con:value", "con:status"]);
    expect(height?.children[0]).toMatchObject({
      value: 8.55,
      qualifiers: [{ name: "uom", value: "urn:adv:uom:m" }],
    });
  });

  it("reads a part kept in its owner's row, as citydb-tool imports an external reference", () => {
    const [reference] = interpretProperties(
      registry(),
      "bldg:Building",
      [
        {
          ...empty,
          id: 20,
          namespace: "core",
          name: "externalReference",
          type_name: "core:ExternalReference",
          val_uri: "DEBE01YYK000019h",
          val_codespace: "http://repository.gdi-de.org/schemas/adv/citygml/fdv/art.htm#_9100",
        },
      ],
      new Map(),
    );
    expect(reference?.qualifiers).toEqual([
      {
        name: "informationSystem",
        value: "http://repository.gdi-de.org/schemas/adv/citygml/fdv/art.htm#_9100",
      },
    ]);
    expect(reference?.children).toMatchObject([
      { name: "core:targetResource", type: "core:URI", value: "DEBE01YYK000019h", children: [] },
    ]);
  });

  it("defines codes whose code space is a registered codelist", () => {
    expect(byName("bldg:function")).toMatchObject({
      value: "1000",
      definition: "residential building",
    });
    expect(byName("bldg:roofType")?.definition).toBeUndefined();
  });

  it("reads codes without a code space with the code list the profile binds", () => {
    const bare = rows.map((r) => (r.id === 14 ? { ...r, val_codespace: null } : r));
    const read = (lists: Record<string, string>) =>
      interpretProperties(registry(), "bldg:Building", bare, new Map([[2, roof]]), lists).find(
        (p) => p.name === "bldg:function",
      )?.definition;
    expect(read({})).toBeUndefined();
    expect(
      read({
        "bldg:function":
          "http://www.sig3d.org/codelists/standard/building/2.0/_AbstractBuilding_function.xml",
      }),
    ).toBe("residential building");
  });

  it("attaches help text from the class or type definition", () => {
    expect(byName("bldg:roofType")?.description).toMatch(/roof/i);
  });

  it("resolves references to features, geometries and addresses", () => {
    expect(byName("core:boundary")?.reference).toEqual({
      kind: "feature",
      relation: "contains",
      feature: roof,
    });
    expect(byName("core:lod2Solid")).toMatchObject({
      reference: { kind: "geometry", id: 1 },
      qualifiers: [{ name: "lod", value: "2" }],
    });
    expect(byName("bldg:address")?.reference).toEqual({ kind: "address", id: 1 });
  });

  it("shows generic attributes, which have no definition in the registry", () => {
    expect(byName("gen:StandLK")).toMatchObject({ value: "2014-07-28" });
    expect(byName("gen:StandLK")?.description).toMatch(/string/i);
  });
});
