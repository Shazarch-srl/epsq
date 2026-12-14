/**
 * The catalogue of what `propose` takes: each kind made into the operations the editor's own
 * tools make, and the first item that cannot be made named by its place.
 */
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

/** Deps over one current building, B1, at version 7. */
const deps = {
  store: {
    registry,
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
