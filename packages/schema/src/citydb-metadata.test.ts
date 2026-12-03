import { describe, expect, it } from "vitest";
import fixture from "../fixtures/citydb-metadata.json" with { type: "json" };
import { type CityDbMetadata, fromCityDbMetadata } from "./citydb-metadata.ts";
import { effectiveProperties, effectiveType, type Registry } from "./registry.ts";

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

  it("reports unknown namespaces instead of guessing", () => {
    const broken: CityDbMetadata = { ...metadata, namespaces: metadata.namespaces.slice(1) };
    const build = fromCityDbMetadata(broken);
    expect(build.ok).toBe(false);
  });
});
