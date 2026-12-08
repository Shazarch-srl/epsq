import type { NewTerrain, TerrainLayer } from "@epsq/db";
import { decodeMeshBatch, surfaceMeshBatch } from "@epsq/geometry";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { routeTerrains, type TerrainStore } from "./terrains.ts";

const ID = "00000000-0000-4000-8000-0000000000d1";
const added: NewTerrain[] = [];
let meshedNear: unknown;
const store: TerrainStore = {
  list: async () => [],
  add: async (terrain) => {
    added.push(terrain);
    return { id: ID, name: terrain.name } as TerrainLayer;
  },
  retire: async (id) => id === ID,
  mesh: async (id, _side, near) => {
    meshedNear = near;
    return id === ID
      ? surfaceMeshBatch(
          [0, 0, 0],
          { id: 0, objectid: ID, className: "terrain" },
          "terrain",
          [
            [0, 0, 0],
            [1, 0, 0],
            [0, 1, 0],
          ],
          [0, 1, 2],
        )
      : undefined;
  },
  // As PostGIS: horizontal CRSs only, so the vertical datum 7837 is recorded unchecked.
  knownSrid: async (srid) => srid === 25833,
  toEcef: async (points) => points.map(([x, y, z]) => [x + 1, y + 1, z + 1]),
  databaseSrid: 25833,
  // Covered east of x 392000 only.
  ground: async (points) =>
    points.every(([x]) => x >= 392000)
      ? { lowest: 34.2, highest: 35.1, layer: { id: ID, name: "DGM1", sourceId: "s1" } }
      : undefined,
};

function app(person: string | undefined, readOnly?: string) {
  const hono = new Hono();
  routeTerrains(hono, store, { identify: () => person, readOnly });
  return hono;
}

const layer = {
  name: "DGM1 392_5819",
  srid: 25833,
  verticalSrid: 7837,
  west: 392000,
  north: 5820000,
  cellWidth: 1,
  cellHeight: 1,
  columns: 2,
  rows: 2,
  file: { name: "dgm1_392_5819.xyz", sha256: "a".repeat(64) },
};

function form(fields: object, heights: number[]) {
  const body = new FormData();
  body.set("layer", JSON.stringify(fields));
  const bytes = new Uint8Array(heights.length * 4);
  const view = new DataView(bytes.buffer);
  for (const [i, h] of heights.entries()) view.setFloat32(i * 4, h, true);
  body.set("heights", new File([bytes], "heights.f32"));
  return { method: "POST", body };
}

describe("terrain routes", () => {
  it("adds a layer from its heights and what they are, with its file as the source", async () => {
    const response = await app("Tess").request("/terrains", form(layer, [34, 35, Number.NaN, 36]));
    expect(response.status).toBe(200);
    expect(added.at(-1)).toMatchObject({
      name: "DGM1 392_5819",
      verticalSrid: 7837,
      person: "Tess",
      grid: { columns: 2, rows: 2, srid: 25833 },
      source: {
        title: "dgm1_392_5819.xyz",
        checksum: `sha256:${"a".repeat(64)}`,
        crs: "EPSG:25833",
      },
    });
    expect([...(added.at(-1)?.grid.heights ?? [])].slice(0, 2)).toEqual([34, 35]);
  });

  it("refuses heights that do not fill the grid, an unknown CRS, or no person", async () => {
    expect((await app("Tess").request("/terrains", form(layer, [1, 2, 3]))).status).toBe(400);
    expect(
      (await app("Tess").request("/terrains", form({ ...layer, srid: 1 }, [1, 2, 3, 4]))).status,
    ).toBe(422);
    expect(
      (await app("Tess").request("/terrains", form({ ...layer, name: " " }, [1, 2, 3, 4]))).status,
    ).toBe(400);
    expect((await app(undefined).request("/terrains", form(layer, [1, 2, 3, 4]))).status).toBe(401);
    expect(
      (await app("Tess", "a replica").request("/terrains", form(layer, [1, 2, 3, 4]))).status,
    ).toBe(403);
  });

  it("meshes and retires a layer by its id, and answers 404 for another", async () => {
    const mesh = await app("Tess").request(`/terrains/${ID}/mesh?side=100`);
    expect(decodeMeshBatch(await mesh.arrayBuffer()).indices).toEqual(Uint32Array.of(0, 1, 2));
    expect((await app("Tess").request("/terrains/nope/mesh")).status).toBe(404);
    expect((await app("Tess").request(`/terrains/${ID}/mesh?side=1`)).status).toBe(400);
    const near = await app("Tess").request(`/terrains/${ID}/mesh?near=1,2,3&radius=200`);
    expect(near.status).toBe(200);
    expect(meshedNear).toEqual({ point: [1, 2, 3], radius: 200 });
    for (const query of ["near=1,2&radius=200", "near=1,2,3", "near=1,2,3&radius=9000"]) {
      expect((await app("Tess").request(`/terrains/${ID}/mesh?${query}`)).status).toBe(400);
    }
    expect((await app("Tess").request(`/terrains/${ID}/retire`, { method: "POST" })).status).toBe(
      200,
    );
    expect((await app("Tess").request("/terrains/nope/retire", { method: "POST" })).status).toBe(
      404,
    );
  });

  it("outlines a grid in the database CRS unless told another", async () => {
    const box = { west: 0, north: 2, east: 3, south: 0, height: 34 };
    const post = (body: object) =>
      app("Tess").request("/terrains/outline", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const answer = await post(box);
    expect(await answer.json()).toEqual({
      srid: 25833,
      corners: [
        [1, 3, 35],
        [4, 3, 35],
        [4, 1, 35],
        [1, 1, 35],
      ],
    });
    expect((await post({ ...box, srid: 4 })).status).toBe(422);
    expect((await post({ ...box, west: "a" })).status).toBe(400);
  });

  it("reads the ground along an outline, null where no layer covers it, 400 for no points", async () => {
    const ground = (points: unknown) =>
      app(undefined).request("/terrains/ground", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ points }),
      });
    const covered = await ground([
      [392001, 5819001],
      [392005, 5819001],
      [392005, 5819004],
    ]);
    expect(await covered.json()).toMatchObject({ lowest: 34.2, layer: { sourceId: "s1" } });
    expect(await (await ground([[391000, 5819001]])).json()).toBeNull();
    expect((await ground([])).status).toBe(400);
    expect((await ground([[392001, "north"]])).status).toBe(400);
  });
});
