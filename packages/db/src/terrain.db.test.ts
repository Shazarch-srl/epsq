/**
 * Terrain layers against the dev 3DCityDB (ADR-0021), in a transaction that is rolled back.
 * Run with `pnpm test:db`.
 */
import { readFileSync } from "node:fs";
import { readAsciiGrid } from "@epsq/geometry";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addTerrain, knownSrid, listTerrains, retireTerrain, terrainMesh } from "./terrain.ts";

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

    expect(await retireTerrain(tx, layer.id, PERSON)).toBe(true);
    expect(await retireTerrain(tx, layer.id, PERSON)).toBe(false);
    expect((await listTerrains(tx)).map((l) => l.id)).not.toContain(layer.id);
    expect(await terrainMesh(tx, layer.id, 1000)).toBeUndefined();
  });
});
