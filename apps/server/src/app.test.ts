import type { FeatureDetail } from "@groma/core";
import { buildMeshBatch, decodeMeshBatch } from "@groma/geometry";
import { createRegistry, type Registry } from "@groma/schema";
import { describe, expect, it } from "vitest";
import { createApp, type ReadStore } from "./app.ts";

const build = createRegistry({
  classes: [{ name: "x:Thing", isAbstract: false, isTopLevel: true, properties: [] }],
});
if (!build.ok) throw new Error("fixture registry");
const registry: Registry = build.registry;

const thing: FeatureDetail = {
  id: 7,
  objectid: "T7",
  className: "x:Thing",
  provenance: {},
  properties: [],
};

const calls: unknown[] = [];
const store: ReadStore = {
  registry,
  countByClass: async () => [{ className: "x:Thing", count: 1 }],
  listFeatures: async (query) => {
    calls.push(query);
    return [thing];
  },
  getFeature: async (id) => (id === 7 ? thing : undefined),
  meshes: async (bbox, limit) => {
    calls.push({ bbox, limit });
    return buildMeshBatch([0, 0, 0], [{ id: 7, objectid: "T7" }], []);
  },
};
const app = createApp({ version: "test", store });

describe("GET /health", () => {
  it("reports status, version and whether a database is attached", async () => {
    const response = await createApp({ version: "test" }).request("/health");
    expect(await response.json()).toEqual({ status: "ok", version: "test", database: false });
  });
});

describe("GET /features", () => {
  it("rejects classes that are not in the registry", async () => {
    expect((await app.request("/features?class=x:Nope")).status).toBe(400);
  });

  it("clamps paging parameters", async () => {
    await app.request("/features?class=x:Thing&limit=5000&offset=-3");
    expect(calls.at(-1)).toEqual({ className: "x:Thing", limit: 200, offset: 0 });
  });
});

describe("GET /features/:id", () => {
  it("returns the feature or 404", async () => {
    expect(await (await app.request("/features/7")).json()).toEqual(thing);
    expect((await app.request("/features/8")).status).toBe(404);
    expect((await app.request("/features/abc")).status).toBe(400);
  });
});

describe("GET /meshes", () => {
  it("returns a binary mesh batch for a valid bbox", async () => {
    const response = await app.request("/meshes?bbox=0,0,10,10&limit=99999");
    expect(response.headers.get("content-type")).toBe("application/octet-stream");
    expect(decodeMeshBatch(await response.arrayBuffer()).features).toEqual([
      { id: 7, objectid: "T7" },
    ]);
    expect(calls.at(-1)).toEqual({ bbox: [0, 0, 10, 10], limit: 10_000 });
  });

  it("rejects malformed or empty boxes", async () => {
    for (const bbox of ["", "1,2,3", "0,0,a,1", "5,0,1,1"]) {
      expect((await app.request(`/meshes?bbox=${bbox}`)).status).toBe(400);
    }
  });
});
