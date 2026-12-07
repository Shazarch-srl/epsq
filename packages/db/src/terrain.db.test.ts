/**
 * Terrain layers against the dev 3DCityDB (ADR-0021), in a transaction that is rolled back.
 * Run with `pnpm test:db`.
 */
import { readFileSync } from "node:fs";
import { readAsciiGrid } from "@epsq/geometry";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  addTerrain,
  groundAlongOutline,
  knownSrid,
  listTerrains,
  readTerrainGrid,
  retireTerrain,
  terrainMesh,
  terrainsAt,
  toEcef,
} from "./terrain.ts";

const configured = process.env.PGHOST !== undefined;
// Its own person: database tests run in parallel transactions.
const PERSON = "Tess Terrain";

describe.skipIf(!configured)("terrain layers on 3DCityDB", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;

  beforeAll(() => {
    pool = new pg.Pool();
  });
  afterAll(() => pool?.end());
  beforeEach(async () => {
    tx = await pool.connect();
    await tx.query("begin");
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  const fixture = new URL("../../geometry/src/terrain-fixtures/grid.asc", import.meta.url);
  const read = readAsciiGrid(readFileSync(fixture, "utf8"));
  if (!read.ok) throw new Error(read.problem);
  const grid = { ...read.grid, srid: 25833 };

  it("stores a grid with its source, lists it, meshes it Earth-centred and retires it", async () => {
    expect(await knownSrid(tx, 25833)).toBe(true);
    expect(await knownSrid(tx, 999999)).toBe(false);
    const layer = await addTerrain(tx, {
      name: "Test DTM",
      grid,
      verticalSrid: 7837,
      source: { title: "grid.asc", checksum: "sha256:test" },
      person: PERSON,
    });
    expect(layer).toMatchObject({
      name: "Test DTM",
      srid: 25833,
      verticalSrid: 7837,
      columns: 7,
      rows: 5,
      west: 392000,
      north: 5819005,
      addedBy: PERSON,
      source: { kind: "dataset", title: "grid.asc", checksum: "sha256:test" },
    });
    expect([layer.minHeight, layer.maxHeight].map((h) => h.toFixed(1))).toEqual(["34.1", "35.1"]);
    expect((await listTerrains(tx)).map((l) => l.id)).toContain(layer.id);

    const mesh = await terrainMesh(tx, layer.id, 1000);
    // Every cell centre but the one without a height, near the Earth's surface.
    expect(mesh?.positions.length).toBe(34 * 3);
    const [x = 0, y = 0, z = 0] = mesh?.origin ?? [];
    expect(Math.hypot(x, y, z)).toBeGreaterThan(6_360_000);
    expect(mesh?.indices.length).toBe(42 * 3);
    // Coarser when asked for fewer points along the longer side.
    expect((await terrainMesh(tx, layer.id, 3))?.positions.length).toBe(9 * 3);
    // Close up, the 3 × 3 cells within a metre of a cell centre, one without a height.
    const [point = [0, 0, 0]] = await toEcef(tx, [[392001.5, 5819002.5, 34.4]], 25833);
    expect((await terrainMesh(tx, layer.id, 1000, { point, radius: 1 }))?.positions.length).toBe(
      8 * 3,
    );
    const far = await terrainMesh(tx, layer.id, 1000, { point: [0, 0, 6_378_000], radius: 1 });
    expect(far?.indices.length).toBe(0);

    expect(await retireTerrain(tx, layer.id, PERSON)).toBe(true);
    expect(await retireTerrain(tx, layer.id, PERSON)).toBe(false);
    expect((await listTerrains(tx)).map((l) => l.id)).not.toContain(layer.id);
    expect(await terrainMesh(tx, layer.id, 1000)).toBeUndefined();
  });

  it("reads a layer's grid back and finds the layers holding points, in their CRS", async () => {
    const layer = await addTerrain(tx, {
      name: "Test DTM",
      grid,
      verticalSrid: undefined,
      source: { title: "grid.asc", checksum: "sha256:test" },
      person: PERSON,
    });
    const stored = await readTerrainGrid(tx, layer.id);
    expect(stored?.srid).toBe(25833);
    expect([...(stored?.heights ?? [])]).toEqual([...grid.heights]);

    const inside: [number, number][] = [
      [392001.5, 5819001.5],
      [392005.5, 5819003.5],
    ];
    const found = (await terrainsAt(tx, inside, 25833)).filter((t) => t.layer.id === layer.id);
    expect(found.map((t) => t.points)).toEqual([inside]);
    const partly = await terrainsAt(tx, [...inside, [392010, 5819001]], 25833);
    expect(partly.map((t) => t.layer.id)).not.toContain(layer.id);
    // The same place in longitude and latitude: transformed into the layer's CRS.
    const [[lon = 0, lat = 0] = []] = (
      await tx.query<{ p: [number, number] }>(
        "select json_build_array(st_x(g), st_y(g)) as p from st_transform(st_setsrid(st_makepoint(392003.5, 5819002.5), 25833), 4326) g",
      )
    ).rows.map((r) => r.p);
    const [far] = (await terrainsAt(tx, [[lon, lat]], 4326)).filter((t) => t.layer.id === layer.id);
    expect(far?.points[0]?.map((v) => v.toFixed(3))).toEqual(["392003.500", "5819002.500"]);

    // The ground at a cell centre, from the layer added last that covers it, with its source.
    const ground = await groundAlongOutline(tx, [[392001.5, 5819001.5]], 25833);
    expect(ground?.lowest).toBeCloseTo(34.3, 5);
    expect(ground?.layer).toEqual({ id: layer.id, name: "Test DTM", sourceId: layer.source.id });
    expect(await groundAlongOutline(tx, [[0, 0]], 25833)).toBeUndefined();
  });
});
