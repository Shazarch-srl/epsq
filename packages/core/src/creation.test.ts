import { buildBuilding, toFootprint } from "@epsq/geometry";
import { type CityDbMetadata, fromCityDbMetadata } from "@epsq/schema";
import { describe, expect, it } from "vitest";
import fixture from "../../schema/fixtures/citydb-metadata.json" with { type: "json" };
import {
  constructionParts,
  featureReferences,
  type NewFeature,
  type NewPolygon,
} from "./creation.ts";
import { collectCreations, collectEdits, parseOperation } from "./operations.ts";

const square = (objectid: string, z = 0): NewPolygon => ({
  objectid,
  exterior: [
    [0, 0, z],
    [1, 0, z],
    [1, 1, z],
    [0, 1, z],
    [0, 0, z],
  ],
});

const building: NewFeature = {
  objectid: "b1",
  className: "bldg:Building",
  geometries: [
    {
      property: "core:lod2Solid",
      lod: "2",
      geometry: {
        type: "Solid",
        objectid: "b1-solid",
        shellObjectid: "b1-shell",
        polygons: [square("p1")],
      },
    },
  ],
  children: [
    {
      property: "core:boundary",
      feature: {
        objectid: "g1",
        className: "con:GroundSurface",
        geometries: [
          {
            property: "core:lod2MultiSurface",
            lod: "2",
            geometry: { type: "MultiSurface", objectid: "g1-ms", polygons: [square("p1")] },
          },
        ],
        children: [],
      },
    },
  ],
};

describe("create-feature", () => {
  it("accepts a well-formed feature tree, sharing polygon objectids between solid and surface", () => {
    const parsed = parseOperation("create-feature", { feature: building });
    expect(parsed.ok).toBe(true);
  });

  it("rejects an open ring", () => {
    const open = { ...square("p2"), exterior: square("p2").exterior.slice(0, 4) };
    const feature = {
      ...building,
      children: [],
      geometries: [
        {
          ...building.geometries[0],
          geometry: { type: "MultiSurface", objectid: "m", polygons: [open] },
        },
      ],
    };
    const parsed = parseOperation("create-feature", { feature });
    expect(parsed).toMatchObject({ ok: false, error: { code: "invalid-params" } });
  });

  it("rejects an unqualified class and repeated feature objectids", () => {
    expect(
      parseOperation("create-feature", { feature: { ...building, className: "Building" } }).ok,
    ).toBe(false);
    const twice = {
      ...building,
      children: [{ property: "core:boundary", feature: { ...building, children: [] } }],
    };
    expect(parseOperation("create-feature", { feature: twice })).toMatchObject({
      ok: false,
      error: { message: "Feature objectids must be unique." },
    });
  });

  it("takes the LoD a reshape ends geometry below, and refuses one that is not an LoD", () => {
    const reshape = (endsBelowLod: unknown) =>
      parseOperation("reshape-feature", { feature: { ...building, endsBelowLod } });
    expect(reshape("2").ok).toBe(true);
    for (const lod of ["0", "5", 2]) {
      expect(reshape(lod)).toMatchObject({
        ok: false,
        error: { message: "endsBelowLod must be 1 to 4." },
      });
    }
  });

  it("rejects coordinates that are not numbers", () => {
    const bad = {
      ...square("p3"),
      exterior: [
        [0, 0, "x"],
        [1, 0, 0],
        [1, 1, 0],
        [0, 0, "x"],
      ],
    };
    const feature = {
      ...building,
      children: [],
      geometries: [
        {
          ...building.geometries[0],
          geometry: { type: "MultiSurface", objectid: "m", polygons: [bad] },
        },
      ],
    };
    expect(parseOperation("create-feature", { feature }).ok).toBe(false);
  });
});

describe("features a creation names without containing them", () => {
  const storey = { objectid: "s1", className: "bldg:Storey", geometries: [], children: [] };
  const naming = (references: unknown) => ({
    ...building,
    children: [{ property: "bldg:buildingSubdivision", feature: { ...storey, references } }],
  });
  const room = { property: "bldg:buildingRoom", objectid: "r1" };

  it("are recorded and found anywhere in the tree", () => {
    const parsed = parseOperation("create-feature", { feature: naming([room]) });
    expect(parsed.ok).toBe(true);
    const found = featureReferences(naming([room]) as NewFeature);
    expect(found.map((r) => [r.from.objectid, r.property, r.objectid])).toEqual([
      ["s1", "bldg:buildingRoom", "r1"],
    ]);
  });

  it("are refused without a qualified property and an objectid", () => {
    for (const references of ["r1", [{ ...room, property: "room" }], [{ ...room, objectid: "" }]]) {
      expect(parseOperation("create-feature", { feature: naming(references) }).ok).toBe(false);
    }
  });
});

describe("create-feature from the building tool", () => {
  it("accepts every roof the tool builds", () => {
    const drawn = toFootprint([
      [390000, 5820000],
      [390012, 5820000],
      [390012, 5820008],
      [390000, 5820008],
    ]);
    if (!drawn.ok) throw new Error("expected a footprint");
    for (const roof of [
      { type: "flat" as const },
      { type: "shed" as const, ridgeHeight: 9 },
      { type: "gable" as const, ridgeHeight: 10 },
      { type: "hip" as const, ridgeHeight: 10 },
    ]) {
      const built = buildBuilding({
        objectid: `b-${roof.type}`,
        footprint: drawn.footprint,
        baseHeight: 34,
        eavesHeight: 6,
        lod: 2,
        roof,
      });
      if (!built.ok) throw new Error(JSON.stringify(built.problems));
      expect(parseOperation("create-feature", { feature: built.feature }).ok).toBe(true);
    }
  });
});

describe("collectCreations", () => {
  const at = (name: string, params: Record<string, unknown>) => ({ name, params });

  it("keeps the last creation of a root and drops reverted ones", () => {
    const other = { ...building, objectid: "b2", children: [] };
    const creations = collectCreations([
      at("create-feature", { feature: building }),
      at("create-feature", { feature: other }),
      at("revert-creation", { objectid: "b2" }),
    ]);
    expect([...creations.keys()]).toEqual(["b1"]);
  });

  it("leaves property edits to collectEdits, which ignores creations", () => {
    const operations = [
      at("create-feature", { feature: building }),
      at("set-property", {
        objectids: ["b1"],
        property: "bldg:roofType",
        values: [{ type: "core:Code", value: "1000" }],
      }),
    ];
    expect([...collectEdits(operations).keys()]).toEqual(["b1"]);
    expect([...collectCreations(operations).keys()]).toEqual(["b1"]);
  });

  it("drops the edits of a removed feature with it, so the commit never edits a missing one", () => {
    const operations = [
      at("create-feature", { feature: building }),
      at("set-property", {
        objectids: ["b1"],
        property: "bldg:roofType",
        values: [{ type: "core:Code", value: "1000" }],
      }),
      at("revert-creation", { objectid: "b1" }),
    ];
    expect(collectEdits(operations).size).toBe(0);
  });
});

describe("constructionParts", () => {
  const build = fromCityDbMetadata(fixture as unknown as CityDbMetadata);
  if (!build.ok) throw new Error(build.problems.join("\n"));
  const { registry } = build;

  it("adds bridge parts to a bridge and building parts to a building", () => {
    expect(constructionParts(registry, "brid:Bridge")?.part).toBe("brid:BridgePart");
    expect(constructionParts(registry, "bldg:Building")?.property).toBe("bldg:buildingPart");
  });

  it("adds no parts to what is not a construction, though its class contains its own kind", () => {
    expect(constructionParts(registry, "tran:Road")).toBeUndefined();
    expect(constructionParts(registry, "bldg:Storey")).toBeUndefined();
    expect(constructionParts(registry, "con:OtherConstruction")).toBeUndefined();
  });
});
