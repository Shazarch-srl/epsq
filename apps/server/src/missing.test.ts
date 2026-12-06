import { type CityDbMetadata, fromCityDbMetadata } from "@epsq/schema";
import { NO_PROFILE, type Profile } from "@epsq/validation";
import { describe, expect, it, vi } from "vitest";
import fixture from "../../../packages/schema/fixtures/citydb-metadata.json" with { type: "json" };
import { missingOf } from "./missing.ts";

// A building b1 with parts p1 and p2 and a room r1; only p1 has a roof type.
const classes = new Map([
  ["b1", "bldg:Building"],
  ["p1", "bldg:BuildingPart"],
  ["p2", "bldg:BuildingPart"],
  ["r1", "bldg:BuildingRoom"],
]);
const properties = new Map([
  ["b1", new Set(["bldg:function"])],
  ["p1", new Set(["bldg:roofType"])],
]);
const contained = [
  { id: 11, objectid: "p1", className: "bldg:BuildingPart", via: "bldg:buildingPart" },
  { id: 12, objectid: "p2", className: "bldg:BuildingPart", via: "bldg:buildingPart" },
  { id: 13, objectid: "r1", className: "bldg:BuildingRoom", via: "bldg:buildingRoom" },
];

vi.mock("@epsq/db", () => ({
  partsAround: async (_db: unknown, objectids: string[], via: string[]) =>
    new Map(
      objectids.some((id) => classes.has(id))
        ? [["b1", contained.filter((p) => via.includes(p.via))]]
        : [],
    ),
  classesOf: async (_db: unknown, ids: string[]) =>
    new Map(ids.flatMap((id) => (classes.has(id) ? [[id, classes.get(id)]] : []))),
  propertyNamesOf: async (_db: unknown, ids: string[]) =>
    new Map(ids.map((id) => [id, properties.get(id) ?? new Set()])),
}));

const build = fromCityDbMetadata(fixture as unknown as CityDbMetadata);
if (!build.ok) throw new Error(build.problems.join("\n"));
const registry = build.registry;
const profile: Profile = {
  ...NO_PROFILE,
  id: "municipal",
  version: 1,
  title: "Municipal",
  required: [{ class: "bldg:Building", properties: ["bldg:function", "bldg:roofType"] }],
};
const db = { query: async () => ({ rows: [] }) } as never;

describe("missingOf", () => {
  it("reports a building's parts that lack what it lacks, out of its parts", async () => {
    expect(await missingOf(db, registry, profile, "b1")).toEqual([
      {
        property: "bldg:roofType",
        parts: { lacking: [{ id: 12, objectid: "p2", className: "bldg:BuildingPart" }], of: 2 },
      },
    ]);
  });

  it("reports on a part what its building asks of it", async () => {
    expect(await missingOf(db, registry, profile, "p2")).toEqual([{ property: "bldg:roofType" }]);
    expect(await missingOf(db, registry, profile, "p1")).toEqual([]);
  });

  it("asks nothing without required properties", async () => {
    expect(await missingOf(db, registry, NO_PROFILE, "b1")).toEqual([]);
  });
});
