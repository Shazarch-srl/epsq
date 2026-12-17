/**
 * The catalogue of what `propose` takes: each kind made into the operations the editor's own
 * tools make, and the first item that cannot be made named by its place.
 */
import {
  BUILDING_PARTS,
  type BuildingPartsSource,
  buildBuildingPart,
  toFootprint,
} from "@epsq/geometry";
import { createRegistry } from "@epsq/schema";
import { describe, expect, it } from "vitest";
import type { ReadStore } from "../../reads.ts";
import { proposedOperations } from "./catalogue.ts";
import type { ProposalDeps } from "./kind.ts";

const construction = (name: string) => ({
  name,
  isAbstract: false,
  isTopLevel: true,
  superclass: "con:AbstractConstruction",
  properties: [],
});
const build = createRegistry({
  classes: [
    { name: "con:AbstractConstruction", isAbstract: true, isTopLevel: false, properties: [] },
    construction("bldg:Building"),
    construction("con:OtherConstruction"),
  ],
});
if (!build.ok) throw new Error("fixture registry");
const { registry } = build;

/** A flat block `height` m high over the rectangle from (x, y), as the part tool builds it. */
function block(objectid: string, [x, y, width, depth]: readonly number[], height: number) {
  const shape = toFootprint(rectangle(x ?? 0, y ?? 0, width ?? 0, depth ?? 0));
  if (!shape.ok) throw new Error("fixture footprint");
  const part = buildBuildingPart({
    objectid,
    footprint: shape.footprint,
    baseHeight: 0,
    eavesHeight: height,
    roof: { type: "flat" },
  });
  if (!part.ok) throw new Error("fixture part");
  return part.feature;
}

const rectangle = (x: number, y: number, width: number, depth: number): [number, number][] => [
  [x, y],
  [x + width, y],
  [x + width, y + depth],
  [x, y + depth],
];

/** B1 as one 10 × 10 m shell, which the part tool can extend. */
const B1_PARTS: BuildingPartsSource = {
  ok: true,
  snapshot: {
    objectid: "B1",
    relation: BUILDING_PARTS,
    version: 7,
    members: [{ feature: block("B1", [0, 0, 10, 10], 10) }],
    main: true,
  },
  movesTerrainIntersectionCurve: false,
};

/** Deps over one current building, B1, at version 7, in a draft that has nothing yet. */
const deps = {
  drafted: [],
  store: {
    registry,
    buildingParts: async () => B1_PARTS,
    classChangeSource: async () => ({
      objectid: "B1",
      className: "bldg:Building",
      properties: [],
      contains: [],
    }),
  } as Partial<ReadStore> as ReadStore,
  current: async (objectid: string) =>
    objectid === "B1" ? { id: 7, className: "bldg:Building" } : undefined,
  newId: () => "n1",
} as Partial<ProposalDeps> as ProposalDeps;

const square = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];

describe("proposedOperations", () => {
  it("changes a construction's class and removes a feature at their current version", async () => {
    const made = await proposedOperations(
      {
        classChanges: [{ objectid: "B1", class: "OtherConstruction" }],
        removals: [{ objectid: "B1" }],
      },
      deps,
    );
    expect(made).toEqual({
      ok: true,
      value: [
        {
          name: "change-feature-class",
          params: {
            objectid: "B1",
            baseVersion: 7,
            className: "con:OtherConstruction",
            newObjectid: "epsq-n1",
            dropped: [],
          },
        },
        { name: "remove-feature", params: { objectid: "B1", baseVersion: 7 } },
      ],
    });
  });

  it("builds areas and objects with the kernel, recording how", async () => {
    const made = await proposedOperations(
      {
        areas: [{ class: "luse:LandUse", outline: square, height: 30 }],
        objects: [
          {
            class: "frn:CityFurniture",
            at: [5, 5],
            baseHeight: 30,
            shape: { kind: "post", diameter: 0.2, height: 1 },
          },
        ],
      },
      deps,
    );
    if (!made.ok) throw new Error(made.error);
    expect(made.value.map((o) => o.name)).toEqual(["create-feature", "create-feature"]);
    expect(made.value[0]?.params).toMatchObject({
      feature: { objectid: "epsq-n1", className: "luse:LandUse" },
      generator: { tool: "epsq propose", inputs: { height: 30 } },
    });
  });

  it("names the first item it cannot make, and writes nothing for any", async () => {
    expect(
      await proposedOperations(
        {
          areas: [{ class: "luse:LandUse", outline: square, height: 30 }],
          objects: [{ class: "frn:CityFurniture", at: [5, 5], baseHeight: 30, shape: {} }],
        },
        deps,
      ),
    ).toEqual({ ok: false, error: "objects[0]: shape.kind is box or post." });
    expect(await proposedOperations({ removals: [{ objectid: "X9" }] }, deps)).toEqual({
      ok: false,
      error: "removals[0]: X9 is not a current feature.",
    });
    expect(
      await proposedOperations({ classChanges: [{ objectid: "B1", class: "x:Nothing" }] }, deps),
    ).toEqual({ ok: false, error: "classChanges[0]: x:Nothing is not a registered class." });
  });
});

describe("parts", () => {
  /** A part east of B1, one corner 6 mm off its wall as a model may read it. */
  const east = (partObjectid: string, y: number) => ({
    objectid: "B1",
    partObjectid,
    footprint: [
      [10.006, y],
      [15, y],
      [15, y + 3],
      [10, y + 3],
    ],
    baseHeight: 0,
    eavesHeight: 4,
    roof: "flat",
  });

  it("adds a part to a current building as the part tool does, its corners on the wall", async () => {
    const made = await proposedOperations({ parts: [east("P1", 1)] }, deps);
    if (!made.ok) throw new Error(made.error);
    const [operation] = made.value;
    expect(operation?.name).toBe("add-building-parts");
    expect(operation?.params).toMatchObject({
      baseVersion: 7,
      virtual: false,
      parts: [{ objectid: "P1" }],
      feature: { objectid: "B1", children: [{ feature: { objectid: "P1-main" } }, {}] },
      generator: { tool: "epsq propose" },
    });
  });

  it("keeps the parts the draft or the call already adds, and their kind of contact", async () => {
    const first = await proposedOperations({ parts: [{ ...east("P1", 0), virtual: true }] }, deps);
    if (!first.ok) throw new Error(first.error);
    const drafted = first.value.map((o) => ({ name: o.name, params: o.params as object }));
    const later = await proposedOperations(
      { parts: [east("P2", 3.5), east("P3", 7)] },
      { ...deps, drafted: drafted as ProposalDeps["drafted"] },
    );
    if (!later.ok) throw new Error(later.error);
    expect(
      later.value.map((o) => o.params as { parts: { objectid: string }[]; virtual: boolean }),
    ).toMatchObject([
      { parts: [{ objectid: "P1" }, { objectid: "P2" }], virtual: true },
      { parts: [{ objectid: "P1" }, { objectid: "P2" }, { objectid: "P3" }], virtual: true },
    ]);
  });

  it("refuses a part that overlaps, or a building that is not current, and says why", async () => {
    expect(await proposedOperations({ parts: [east("P1", 1), east("P2", 2)] }, deps)).toEqual({
      ok: false,
      error:
        "parts[1]: B1: The parts overlap in plan. Draw adjoining volumes with separate footprints.",
    });
    expect(
      await proposedOperations({ parts: [{ ...east("P1", 1), objectid: "X9" }] }, deps),
    ).toEqual({ ok: false, error: "parts[0]: There is no current building X9." });
  });

  it("says which surface needs the ground class when the building has none", async () => {
    const refusing = {
      ...deps,
      store: {
        ...deps.store,
        buildingParts: async () => ({
          ok: false,
          problem: "It stands on no ground surface.",
          remedy: { kind: "classify-base", base: "B1-wall-5" },
        }),
      } as Partial<ReadStore> as ReadStore,
    };
    const made = await proposedOperations({ parts: [east("P1", 1)] }, refusing);
    expect(made.ok ? "" : made.error).toBe(
      "parts[0]: B1: It stands on no ground surface. Its ground surface B1-wall-5 would need " +
        "the ground class first (surfaceClasses); the part can be added once that is committed.",
    );
  });
});
