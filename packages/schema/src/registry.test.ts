import { describe, expect, it } from "vitest";
import {
  type ClassDef,
  createRegistry,
  effectiveProperties,
  isSubclass,
  propertyDef,
} from "./registry.ts";

// Illustrative fixture shaped like 3DCityDB v5 OBJECTCLASS metadata (not a full extract).
const fixture: ClassDef[] = [
  {
    name: "core:AbstractObject",
    isAbstract: true,
    isTopLevel: false,
    properties: [{ name: "identifier", namespace: "core", type: "core:Code" }],
  },
  {
    name: "core:AbstractFeature",
    isAbstract: true,
    isTopLevel: false,
    superclass: "core:AbstractObject",
    properties: [{ name: "description", namespace: "core", type: "core:String" }],
  },
  {
    name: "bldg:AbstractBuilding",
    isAbstract: true,
    isTopLevel: false,
    superclass: "core:AbstractFeature",
    properties: [{ name: "roofType", namespace: "bldg", type: "core:Code" }],
  },
  {
    name: "bldg:Building",
    isAbstract: false,
    isTopLevel: true,
    superclass: "bldg:AbstractBuilding",
    properties: [
      {
        name: "buildingPart",
        namespace: "bldg",
        target: "bldg:BuildingPart",
        relationType: "contains",
      },
      { name: "description", namespace: "core", type: "core:StringOrRef" },
    ],
  },
];

function registry() {
  const build = createRegistry({ classes: fixture });
  if (!build.ok) throw new Error(build.problems.join("; "));
  return build.registry;
}

describe("effectiveProperties", () => {
  it("combines the superclass chain from the root down", () => {
    const names = effectiveProperties(registry(), "bldg:Building")?.map((p) => p.name);
    expect(names).toEqual(["identifier", "description", "roofType", "buildingPart"]);
  });

  it("lets a subclass redeclaration replace the inherited property", () => {
    const description = effectiveProperties(registry(), "bldg:Building")?.find(
      (p) => p.name === "description",
    );
    expect(description?.type).toBe("core:StringOrRef");
  });

  it("returns undefined for an unknown class", () => {
    expect(effectiveProperties(registry(), "bldg:Nope")).toBeUndefined();
  });
});

describe("propertyDef", () => {
  it("finds a property the class declares or inherits", () => {
    expect(propertyDef(registry(), "bldg:Building", "bldg:roofType")?.type).toBe("core:Code");
  });

  it("gives a generic attribute the type of its value, and text when that is none it can have", () => {
    const typeOf = (type?: string) =>
      propertyDef(registry(), "bldg:Building", "gen:Survey: area", type);
    expect(typeOf("core:Measure")).toEqual({
      namespace: "gen",
      name: "Survey: area",
      type: "core:Measure",
    });
    expect(typeOf("con:Height")?.type).toBe("core:String");
    expect(typeOf()?.type).toBe("core:String");
  });

  it("returns undefined for a property no class declares, and for an unknown class", () => {
    expect(propertyDef(registry(), "bldg:Building", "bldg:nope")).toBeUndefined();
    expect(propertyDef(registry(), "bldg:Building", "gen:")).toBeUndefined();
    expect(propertyDef(registry(), "bldg:Nope", "gen:area")).toBeUndefined();
  });
});

describe("isSubclass", () => {
  it("follows the superclass chain, the class itself included", () => {
    expect(isSubclass(registry(), "bldg:Building", "bldg:Building")).toBe(true);
    expect(isSubclass(registry(), "bldg:Building", "core:AbstractFeature")).toBe(true);
    expect(isSubclass(registry(), "core:AbstractFeature", "bldg:Building")).toBe(false);
    expect(isSubclass(registry(), "bldg:Nope", "core:AbstractObject")).toBe(false);
  });
});

describe("createRegistry", () => {
  it("reports duplicate classes", () => {
    const build = createRegistry({ classes: [...fixture, fixture[0] as ClassDef] });
    expect(build.ok).toBe(false);
  });

  it("reports unknown superclasses", () => {
    const orphan: ClassDef = {
      name: "x:Orphan",
      isAbstract: false,
      isTopLevel: true,
      superclass: "x:Missing",
      properties: [],
    };
    const build = createRegistry({ classes: [orphan] });
    expect(build).toEqual({
      ok: false,
      problems: ["Class x:Orphan extends unknown class x:Missing"],
    });
  });

  it("reports inheritance cycles", () => {
    const a: ClassDef = {
      name: "x:A",
      isAbstract: false,
      isTopLevel: true,
      superclass: "x:B",
      properties: [],
    };
    const b: ClassDef = {
      name: "x:B",
      isAbstract: false,
      isTopLevel: true,
      superclass: "x:A",
      properties: [],
    };
    const build = createRegistry({ classes: [a, b] });
    expect(build.ok).toBe(false);
  });
});
