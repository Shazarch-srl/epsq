/**
 * The read tools (ADR-0036) on a store that answers like the database would: what each sends
 * the store, what it answers a model, and the arguments it refuses.
 */
import { createRegistry } from "@epsq/schema";
import { NO_PROFILE } from "@epsq/validation";
import { describe, expect, it } from "vitest";
import type { ReadStore } from "../../reads.ts";
import type { Tool, ToolDeps } from "../tool.ts";
import { aggregateTool } from "./aggregate.ts";
import { checkTool } from "./check.ts";
import { exportTool, toCsv } from "./export.ts";
import { findTool } from "./find.ts";
import { overviewTool } from "./overview.ts";
import { schemaTool } from "./schema.ts";
import { selectTool } from "./select.ts";
import { sqlTool } from "./sql.ts";

const LIST = "https://example.org/colours";
const build = createRegistry({
  classes: [
    {
      name: "x:Thing",
      description: "Something that stands in the city.",
      isAbstract: false,
      isTopLevel: true,
      properties: [
        { name: "size", namespace: "x", type: "x:Size" },
        { name: "colour", namespace: "x", type: "x:Colour" },
      ],
    },
    { name: "x:Part", isAbstract: false, isTopLevel: false, properties: [] },
  ],
  types: [{ name: "x:Colour", isAbstract: false, valueType: "string", properties: [] }],
  codelists: [{ url: LIST, types: ["x:Colour"], entries: new Map([["red", "Red"]]) }],
});
if (!build.ok) throw new Error("fixture registry");
const { registry } = build;

const profile = {
  ...NO_PROFILE,
  id: "test",
  version: 2,
  title: "Test profile",
  required: [{ class: "x:Thing", properties: ["x:size"] }],
  codeLists: { "x:colour": LIST },
};

/** A store whose calls are recorded, over the fixture registry and profile. */
function storeWith(overrides: Partial<ReadStore>) {
  const calls: unknown[] = [];
  const store = {
    registry,
    srid: 25833,
    profile,
    ...overrides,
  } as ReadStore;
  return { store, calls };
}

const run = (tool: (deps: ToolDeps) => Tool, store: ReadStore, args: object) =>
  tool({ version: "test", store, person: undefined, newId: () => "1" }).call(
    args as Record<string, unknown>,
  );

describe("overview", () => {
  it("answers the CRS, the profile and the features of each top-level class", async () => {
    const { store } = storeWith({
      countByClass: async () => [
        { className: "x:Thing", count: 3 },
        { className: "x:Other", count: 2, ade: "Noise" },
      ],
    });
    expect(await run(overviewTool, store, {})).toMatchObject({
      ok: true,
      value: {
        crs: { srid: 25833 },
        profile: { title: "Test profile", id: "test@2" },
        features: 5,
        classes: [
          { class: "x:Thing", label: "Thing", count: 3 },
          { class: "x:Other", count: 2, ade: "Noise" },
        ],
      },
    });
  });
});

describe("schema", () => {
  const { store } = storeWith({});

  it("answers a class's properties with what the profile asks of them", async () => {
    const answer = await run(schemaTool, store, { class: "thing" });
    expect(answer).toMatchObject({
      ok: true,
      value: {
        class: "x:Thing",
        description: "Something that stands in the city.",
        properties: [
          { name: "x:size", type: "x:Size", required: true },
          { name: "x:colour", type: "x:Colour", codeList: LIST },
        ],
      },
    });
  });

  it("answers a data type with the codes of its code lists", async () => {
    expect(await run(schemaTool, store, { type: "x:Colour" })).toMatchObject({
      ok: true,
      value: {
        name: "x:Colour",
        codeLists: [{ url: LIST, codes: 1, entries: [{ code: "red", definition: "Red" }] }],
      },
    });
  });

  it("finds classes by words of their description, and lists top-level ones without", async () => {
    expect(await run(schemaTool, store, { search: "stands CITY" })).toMatchObject({
      ok: true,
      value: { classes: [{ class: "x:Thing" }], types: [] },
    });
    expect(await run(schemaTool, store, {})).toEqual({
      ok: true,
      value: { classes: [{ class: "x:Thing", label: "Thing" }] },
    });
  });

  it("refuses a class or type the registry does not have", async () => {
    expect(await run(schemaTool, store, { class: "x:Nothing" })).toEqual({
      ok: false,
      error: "x:Nothing is not a registered class.",
    });
    expect(await run(schemaTool, store, { type: "x:Nothing" })).toMatchObject({ ok: false });
  });
});

describe("find", () => {
  it("reads the page asked, and refuses one past its size", async () => {
    const { store, calls } = storeWith({
      findFeatures: async (_query, page) => {
        calls.push(page);
        return { total: 0, features: [] };
      },
    });
    await run(findTool, store, { class: "x:Thing", limit: 10, offset: 20 });
    expect(calls).toEqual([{ limit: 10, offset: 20 }]);
    expect(await run(findTool, store, { limit: 101 })).toEqual({
      ok: false,
      error: "limit is a whole number from 1 to 100.",
    });
  });
});

describe("aggregate", () => {
  it("groups what the query finds as asked, class groups labelled", async () => {
    const { store, calls } = storeWith({
      aggregate: async (query, grouping) => {
        calls.push({ query, grouping });
        return { features: 3, groups: [{ key: "x:Thing", features: 3 }] };
      },
    });
    const answer = await run(aggregateTool, store, { class: "Thing", by: "class" });
    expect(calls).toEqual([
      { query: { className: "x:Thing" }, grouping: { by: "class", limit: 100 } },
    ]);
    expect(answer).toMatchObject({
      ok: true,
      value: { features: 3, groups: [{ key: "x:Thing", label: "Thing", features: 3 }] },
    });
  });

  it("refuses to group by a property that is not qualified", async () => {
    const { store } = storeWith({});
    expect(await run(aggregateTool, store, { by: "size" })).toMatchObject({
      ok: false,
      error: /^by is "class"/,
    });
  });
});

describe("check", () => {
  it("counts what the profile finds missing in the whole model", async () => {
    const { store } = storeWith({
      completeness: async () => [
        { className: "x:Thing", property: "x:size", features: 3, missing: 1 },
      ],
      outsideLists: async () => [],
    });
    expect(await run(checkTool, store, {})).toEqual({
      ok: true,
      value: {
        profile: "Test profile",
        required: [
          { class: "x:Thing", label: "Thing", property: "x:size", features: 3, missing: 1 },
        ],
        codeLists: [],
      },
    });
  });

  it("answers what each feature lacks and what its geometry has wrong", async () => {
    const { store } = storeWith({
      completeness: async () => [
        { className: "x:Thing", property: "x:size", features: 1, missing: 1, objectids: ["T1"] },
      ],
      checkGeometry: async (objectid) =>
        objectid === "T1"
          ? {
              polygons: 6,
              findings: [
                {
                  ruleId: "geometry.planar",
                  ruleVersion: 1,
                  severity: "error",
                  objectid: "T1-roof",
                  message: "The roof is not flat enough.",
                  details: {},
                  at: [],
                },
              ],
            }
          : undefined,
    });
    expect(await run(checkTool, store, { objectids: ["T1", "T9"] })).toEqual({
      ok: true,
      value: {
        profile: "Test profile",
        features: [
          {
            objectid: "T1",
            missing: ["x:size"],
            geometry: {
              polygons: 6,
              findings: [
                {
                  rule: "geometry.planar",
                  severity: "error",
                  message: "The roof is not flat enough.",
                  objectid: "T1-roof",
                },
              ],
            },
          },
          { objectid: "T9", error: "There is no current feature with this objectid." },
        ],
      },
    });
  });

  it("checks the geometry of what a query finds and answers those with findings", async () => {
    const queries: unknown[] = [];
    const { store } = storeWith({
      findFeatures: async (query) => {
        queries.push(query);
        return {
          total: 3,
          features: ["T1", "T2", "T3"].map((objectid, id) => ({
            id,
            objectid,
            className: "x:Thing",
          })),
        };
      },
      checkGeometry: async (objectid) => ({
        polygons: 6,
        findings: (objectid === "T2" ? ["geometry.planar", "geometry.planar"] : []).map(
          (ruleId) => ({
            ruleId,
            ruleVersion: 1,
            severity: "error" as const,
            message: "",
            details: {},
            at: [],
          }),
        ),
      }),
    });
    // More than it checks in full: the objectids become a query, as a class would.
    const objectids = Array.from({ length: 21 }, (_, i) => `T${i}`);
    expect(await run(checkTool, store, { objectids })).toMatchObject({
      ok: true,
      value: {
        found: 3,
        checked: 3,
        withFindings: 1,
        features: [{ objectid: "T2", findings: { "geometry.planar": 2 } }],
      },
    });
    expect(queries).toEqual([{ objectids }]);
  });

  it("refuses a query it cannot read", async () => {
    const { store } = storeWith({});
    expect(await run(checkTool, store, { class: "x:Nothing" })).toEqual({
      ok: false,
      error: "x:Nothing is not a registered class.",
    });
  });
});

describe("select", () => {
  it("answers the query it selects and how many features it finds", async () => {
    const { store } = storeWith({ findFeatures: async () => ({ total: 2, features: [] }) });
    expect(await run(selectTool, store, { objectids: ["T1", "T2"] })).toEqual({
      ok: true,
      value: { selected: { query: { objectids: ["T1", "T2"] }, total: 2 } },
    });
  });

  it("leaves the selection as it was when the query finds nothing", async () => {
    const { store } = storeWith({ findFeatures: async () => ({ total: 0, features: [] }) });
    expect(await run(selectTool, store, { class: "Thing" })).toEqual({
      ok: false,
      error: "The query finds no features: the selection is as it was.",
    });
  });
});

describe("sql", () => {
  it("runs the statement with its limits and answers its rows", async () => {
    const { store, calls } = storeWith({
      readOnlySql: async (text, limits) => {
        calls.push({ text, limits });
        return { ok: true, value: { columns: ["n"], rows: [{ n: 1 }] } };
      },
    });
    expect(await run(sqlTool, store, { sql: " select 1 as n " })).toEqual({
      ok: true,
      value: { columns: ["n"], rows: [{ n: 1 }] },
    });
    expect(calls).toEqual([
      { text: "select 1 as n", limits: { rows: 200, milliseconds: 10_000, characters: 500 } },
    ]);
  });

  it("answers PostgreSQL's refusal for the model to correct its query", async () => {
    const { store } = storeWith({
      readOnlySql: async () => ({
        ok: false,
        error: "cannot execute INSERT in a read-only transaction",
      }),
    });
    expect(await run(sqlTool, store, { sql: "insert" })).toEqual({
      ok: false,
      error: "PostgreSQL refused it: cannot execute INSERT in a read-only transaction",
    });
    expect(await run(sqlTool, store, { sql: "" })).toEqual({
      ok: false,
      error: "Give one SELECT statement as sql.",
    });
  });
});

describe("export", () => {
  const rows = [
    {
      objectid: "T1",
      className: "x:Thing",
      name: 'The "big" one, north',
      values: { "x:size": "3" },
      extent: { type: "Polygon", coordinates: [] },
    },
    { objectid: "T2", className: "x:Thing", values: {} },
  ];

  it("tables what the query finds as CSV, quoting what needs it", async () => {
    const { store, calls } = storeWith({
      featureTable: async (query, options) => {
        calls.push({ query, options });
        return { rows, more: true };
      },
    });
    const answer = await run(exportTool, store, {
      class: "Thing",
      format: "csv",
      properties: ["x:size"],
      name: "things of mine",
    });
    expect(calls).toEqual([
      {
        query: { className: "x:Thing" },
        options: { properties: ["x:size"], extent: false, limit: 1000 },
      },
    ]);
    expect(answer).toEqual({
      ok: true,
      value: {
        query: { className: "x:Thing" },
        features: 2,
        more: true,
        file: {
          name: "things-of-mine.csv",
          type: "text/csv",
          content:
            'objectid,class,name,x:size\r\nT1,x:Thing,"The ""big"" one, north",3\r\nT2,x:Thing,,\r\n',
        },
      },
    });
  });

  it("gives each feature its extent as geometry in GeoJSON, none without one", async () => {
    const { store } = storeWith({ featureTable: async () => ({ rows }) });
    const answer = await run(exportTool, store, { format: "geojson" });
    if (!answer.ok) throw new Error(answer.error);
    const { file } = answer.value as { file: { content: string } };
    expect(JSON.parse(file.content).features.map((f: { geometry: unknown }) => f.geometry)).toEqual(
      [{ type: "Polygon", coordinates: [] }, null],
    );
  });

  it("refuses a property that is not qualified, and a format it does not write", async () => {
    const { store } = storeWith({});
    expect(await run(exportTool, store, { format: "csv", properties: ["size"] })).toMatchObject({
      ok: false,
    });
    expect(await run(exportTool, store, { format: "xlsx" })).toEqual({
      ok: false,
      error: "format is csv or geojson.",
    });
  });

  it("writes only a header when nothing is found", () => {
    expect(toCsv([], ["x:size"])).toBe("objectid,class,name,x:size\r\n");
  });
});
