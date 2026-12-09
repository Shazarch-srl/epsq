import { describe, expect, it } from "vitest";
import fixture from "../fixtures/citydb-metadata.json" with { type: "json" };
import { type CityDbMetadata, fromCityDbMetadata } from "./citydb-metadata.ts";
import {
  codeDefinition,
  effectiveProperties,
  effectiveType,
  partProperties,
  partRelation,
  type Registry,
} from "./registry.ts";

// Real metadata exported from 3DCityDB (see packages/db/scripts/export-metadata.ts).
const metadata = fixture as unknown as CityDbMetadata;

function registry(): Registry {
  const build = fromCityDbMetadata(metadata);
  if (!build.ok) throw new Error(build.problems.join("\n"));
  return build.registry;
}

describe("fromCityDbMetadata on the reference database", () => {
  it("registers every class and data type without problems", () => {
    const { classes, types } = registry();
    expect(classes.size).toBe(metadata.objectClasses.length);
    expect(types.size).toBe(metadata.dataTypes.length);
  });

  it("resolves inherited properties through the full chain", () => {
    const names = effectiveProperties(registry(), "bldg:Building")?.map(
      (p) => `${p.namespace}:${p.name}`,
    );
    expect(names).toEqual(
      expect.arrayContaining([
        "core:objectId",
        "core:name",
        "con:height",
        "bldg:function",
        "bldg:roofType",
        "bldg:buildingPart",
      ]),
    );
  });

  it("maps inline columns and resolves `parent` as a 0-based index (schema-mapping.schema.json)", () => {
    const codeSpace = registry()
      .classes.get("core:Address")
      ?.properties.find((p) => p.name === "codeSpace");
    expect(codeSpace).toMatchObject({
      column: "identifier_codespace",
      parent: "identifier",
      namespace: "core",
    });
  });

  it("keeps upstream metadata as published, even where it looks wrong", () => {
    // In 3DCityDB 5.1.4, core:AbstractObject.codeSpace (column identifier_codespace) has
    // parent index 1, which is objectId; identifier is index 2. Reported as a follow-up;
    // if upstream fixes it, this test fails on the next fixture export and should be updated.
    const codeSpace = effectiveProperties(registry(), "core:AbstractObject")?.find(
      (p) => p.name === "codeSpace",
    );
    expect(codeSpace).toMatchObject({ column: "identifier_codespace", parent: "objectId" });
  });

  it("describes where each data type keeps its value", () => {
    const r = registry();
    expect(effectiveType(r, "core:Code")).toMatchObject({ valueColumn: "val_string" });
    expect(effectiveType(r, "core:Measure")).toMatchObject({ valueColumn: "val_double" });
    expect(effectiveType(r, "con:Height")).toMatchObject({ valueProperty: "value" });
    expect(effectiveType(r, "core:FeatureProperty")?.join).toEqual({
      table: "feature",
      fromColumn: "val_feature_id",
    });
  });

  it("keeps a typed part without a join in its owner's row, and one with a join below it", () => {
    const r = registry();
    const part = (type: string, name: string) =>
      effectiveType(r, type)?.properties.find((p) => p.name === name);
    expect(part("core:ExternalReference", "targetResource")).toMatchObject({
      type: "core:URI",
      inline: true,
    });
    expect(part("con:Height", "value")).not.toHaveProperty("inline");
    expect(part("core:ExternalReference", "informationSystem")).not.toHaveProperty("inline");
  });

  it("loads the codelists shipped with 3DCityDB, keyed by URL", () => {
    const url = "http://www.sig3d.org/codelists/standard/building/2.0/_AbstractBuilding_class.xml";
    expect(registry().codelists.get(url)?.types).toEqual(["bldg:BuildingClassValue"]);
    expect(codeDefinition(registry(), url, "1000")).toBe("habitation");
    expect(codeDefinition(registry(), url, "no-such-code")).toBeUndefined();
    expect(codeDefinition(registry(), "http://example.org/unknown", "1000")).toBeUndefined();
  });

  it("merges codelists that share a URL and reports conflicting definitions", () => {
    const url = "http://example.org/roof";
    const shared: CityDbMetadata = {
      ...metadata,
      codelists: [
        { id: 900, codelist_type: "bldg:RoofTypeValue", url },
        { id: 901, codelist_type: "bldg:OtherRoofValue", url },
      ],
      codelistEntries: [
        { codelist_id: 900, code: "1000", definition: "flat roof" },
        { codelist_id: 901, code: "1000", definition: "flat roof" },
      ],
    };
    const merged = fromCityDbMetadata(shared);
    expect(merged.ok && merged.registry.codelists.get(url)?.types).toEqual([
      "bldg:RoofTypeValue",
      "bldg:OtherRoofValue",
    ]);

    const conflicting: CityDbMetadata = {
      ...shared,
      codelistEntries: [
        { codelist_id: 900, code: "1000", definition: "flat roof" },
        { codelist_id: 901, code: "1000", definition: "gabled roof" },
      ],
    };
    expect(fromCityDbMetadata(conflicting)).toEqual({
      ok: false,
      problems: [`Codelist ${url}: code 1000 has two definitions`],
    });
  });

  it("reports unknown namespaces instead of guessing", () => {
    const broken: CityDbMetadata = { ...metadata, namespaces: metadata.namespaces.slice(1) };
    const build = fromCityDbMetadata(broken);
    expect(build.ok).toBe(false);
  });
});

describe("partProperties on the reference database", () => {
  it("lets a building's parts stand in for what every AbstractBuilding has", () => {
    expect(partProperties(registry(), "bldg:Building", "bldg:roofType")).toEqual([
      "bldg:buildingPart",
    ]);
    expect(partProperties(registry(), "bldg:Building", "bldg:storeysAboveGround")).toEqual([
      "bldg:buildingPart",
    ]);
  });

  it("does not count rooms, installations or surfaces, nor parts for what every feature has", () => {
    // A room's or an installation's function is its own: they declare it themselves.
    expect(partProperties(registry(), "bldg:Building", "bldg:function")).toEqual([
      "bldg:buildingPart",
    ]);
    expect(partProperties(registry(), "bldg:Building", "core:name")).toEqual([]);
    expect(partProperties(registry(), "bldg:BuildingPart", "bldg:roofType")).toEqual([]);
    expect(partProperties(registry(), "bldg:Nope", "bldg:roofType")).toEqual([]);
  });
});

describe("partRelation on the reference database", () => {
  it("finds the parts a building, a bridge and a tunnel contain of their own kind", () => {
    expect(partRelation(registry(), "bldg:Building")).toEqual({
      whole: "bldg:Building",
      part: "bldg:BuildingPart",
      property: "bldg:buildingPart",
    });
    expect(partRelation(registry(), "brid:Bridge")).toEqual({
      whole: "brid:Bridge",
      part: "brid:BridgePart",
      property: "brid:bridgePart",
    });
    expect(partRelation(registry(), "tun:Tunnel")?.part).toBe("tun:TunnelPart");
  });

  it("finds none for a construction without parts, a part, an abstract or an unknown class", () => {
    expect(partRelation(registry(), "con:OtherConstruction")).toBeUndefined();
    expect(partRelation(registry(), "core:AbstractCityObject")).toBeUndefined();
    expect(partRelation(registry(), "bldg:BuildingPart")).toBeUndefined();
    expect(partRelation(registry(), "bldg:Nope")).toBeUndefined();
  });
});
