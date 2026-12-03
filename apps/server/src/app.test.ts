import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  bboxAround: async ([x, y], radius) => [x - radius, y - radius, x + radius, y + radius],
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
    for (const bbox of ["", "1,2,3", "0,0,a,1", "5,0,1,1", "0,0,1,1,1", "0,,1,1"]) {
      expect((await app.request(`/meshes?bbox=${bbox}`)).status).toBe(400);
    }
  });

  it("loads the area around an Earth-centred point", async () => {
    expect((await app.request("/meshes?near=100,200,300&radius=50")).status).toBe(200);
    expect(calls.at(-1)).toEqual({ bbox: [50, 150, 150, 250], limit: 1000 });
  });

  it("rejects a point without a sensible radius", async () => {
    for (const query of [
      "near=1,2,3",
      "near=1,2&radius=5",
      "near=1,2,3&radius=0",
      "near=1,2,3&radius=99999",
    ]) {
      expect((await app.request(`/meshes?${query}`)).status).toBe(400);
    }
  });
});

describe("GET /tiles/*", () => {
  it("says when no context tiles are configured", async () => {
    const response = await app.request("/tiles/tileset.json");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "No context tiles are configured (GROMA_TILES_DIR).",
    });
  });

  it("serves files from the tiles directory and nothing outside it", async () => {
    const tilesDir = await mkdtemp(join(tmpdir(), "groma-tiles-"));
    await writeFile(join(tilesDir, "tileset.json"), '{"asset":{"version":"1.1"}}');
    const withTiles = createApp({ version: "test", store, tilesDir });
    const response = await withTiles.request("/tiles/tileset.json");
    expect(await response.json()).toEqual({ asset: { version: "1.1" } });
    expect((await withTiles.request("/tiles/missing.glb")).status).toBe(404);
    expect((await withTiles.request("/tiles/../package.json")).status).toBe(404);
    expect((await withTiles.request("/tiles/%2e%2e/package.json")).status).toBe(404);
  });
});
