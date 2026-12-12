/**
 * Map layers and facade images against the dev 3DCityDB (ADR-0022), in a transaction that is
 * rolled back. Run with `pnpm test:db`.
 */
import type { Vec3 } from "@epsq/geometry";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  addFacadeImage,
  addMapLayer,
  facadeImageBytes,
  heightsAt,
  listFacadeImages,
  listMapLayers,
  mapFeatureProperties,
  mapFeaturesNear,
  retireFacadeImage,
  retireMapLayer,
  setFacadePoints,
  setMapLayerDisplay,
} from "./map-layers.ts";
import { transformBetween } from "./terrain.ts";

const configured = process.env.PGHOST !== undefined;
// Its own person: database tests run in parallel transactions.
const PERSON = "Mara Maps";

describe.skipIf(!configured)("map layers on 3DCityDB", () => {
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

  // In Berlin's court, EPSG:25833 as the database.
  const [x0, y0] = [392100, 5819100];
  const square = [
    [x0, y0],
    [x0 + 10, y0],
    [x0 + 10, y0 + 10],
    [x0, y0 + 10],
    [x0, y0],
  ];
  const vector = () =>
    addMapLayer(tx, {
      kind: "vector",
      name: "Plots",
      srid: 25833,
      features: [
        { geometry: { type: "Polygon", coordinates: [square] }, properties: { plot: "12/3" } },
        { geometry: { type: "Point", coordinates: [x0 + 5, y0 + 5, 36.5] }, properties: {} },
        // Far away: never near the court.
        { geometry: { type: "Point", coordinates: [x0 + 9000, y0] }, properties: {} },
      ],
      source: { title: "plots.geojson", checksum: "sha256:test" },
      person: PERSON,
      display: { draped: false, height: 34 },
    });
  const near = async (): Promise<Vec3> =>
    (await transformBetween(tx, [[x0 + 5, y0 + 5, 34]], "database", 4978))[0] ?? [0, 0, 0];
  const inDatabase = async (points: readonly Vec3[]) =>
    transformBetween(tx, points, 4978, "database");

  it("stores a vector file's features and places those near a point at their heights", async () => {
    const layer = await vector();
    expect(layer).toMatchObject({
      kind: "vector",
      srid: 25833,
      featureCount: 3,
      draped: false,
      height: 34,
      source: { kind: "dataset", title: "plots.geojson" },
      addedBy: PERSON,
    });
    const placed = await mapFeaturesNear(tx, layer.id, await near(), 100, { limit: 10 });
    expect(placed?.features.map((f) => f.index)).toEqual([0, 1]);
    expect(placed?.more).toBe(false);
    expect(placed?.features.map((f) => f.polygonRings)).toEqual([[[0]], []]);
    const [ring = []] = placed?.features[0]?.lines ?? [];
    const back = await inDatabase(ring);
    expect(back).toHaveLength(5);
    expect(back[1]?.[0]).toBeCloseTo(x0 + 10, 3);
    // Without its own height, at the layer's; a point keeps its own.
    expect(back[1]?.[2]).toBeCloseTo(34, 3);
    const [point] = await inDatabase(placed?.features[1]?.points ?? []);
    expect(point?.[2]).toBeCloseTo(36.5, 3);
    expect(await mapFeatureProperties(tx, layer.id, 0)).toEqual({ plot: "12/3" });
    const one = await mapFeaturesNear(tx, layer.id, await near(), 100, { limit: 1 });
    expect(one?.more).toBe(true);
  });

  it("drapes features on a terrain, cut to follow it, where it has heights", async () => {
    const layer = await vector();
    const draped = await setMapLayerDisplay(tx, layer.id, { draped: true });
    expect(draped?.draped).toBe(true);
    // A plane rising 1 m every 10 m eastwards, cells of 1 m over the square.
    const terrain = {
      srid: 25833,
      west: x0 - 5,
      north: y0 + 20,
      cellWidth: 1,
      cellHeight: 1,
      columns: 30,
      rows: 30,
      heights: Float32Array.from({ length: 900 }, (_, i) => 30 + ((i % 30) + 0.5 - 5) / 10),
    };
    const placed = await mapFeaturesNear(tx, layer.id, await near(), 100, { terrain, limit: 10 });
    const ring = await inDatabase(placed?.features[0]?.lines[0] ?? []);
    // Each 10 m side cut into 2 m pieces; only the square's own corners snap.
    expect(ring).toHaveLength(21);
    expect(placed?.features[0]?.polygonRings).toEqual([[0]]);
    expect(placed?.features[0]?.vertices).toHaveLength(5);
    for (const [x = 0, , z = 0] of ring) expect(z).toBeCloseTo(30 + (x - x0) / 10, 2);
  });

  it("keeps a layer's data and source, changes its display, and retires it once", async () => {
    const layer = await vector();
    const service = await addMapLayer(tx, {
      kind: "wms",
      name: "TrueDOP 2024",
      service: { url: "https://example.test/wms", layer: "dop", srid: 25833 },
      source: { title: "TrueDOP 2024", uri: "https://example.test/wms" },
      person: PERSON,
    });
    expect(service.position).toBeGreaterThan(layer.position);
    expect(service).toMatchObject({ draped: true, height: 0, opacity: 1 });
    expect(await setMapLayerDisplay(tx, service.id, { opacity: 0.5 })).toMatchObject({
      opacity: 0.5,
    });
    await tx.query("savepoint s");
    await expect(
      tx.query("update epsq.map_layer set name = 'Other' where id = $1", [service.id]),
    ).rejects.toThrow(/only draped, height, opacity, position/);
    await tx.query("rollback to savepoint s");
    await expect(
      tx.query("delete from epsq.map_feature where layer_id = $1", [layer.id]),
    ).rejects.toThrow(/never change/);
    await tx.query("rollback to savepoint s");
    expect(await retireMapLayer(tx, layer.id, PERSON)).toBe(true);
    expect(await retireMapLayer(tx, layer.id, PERSON)).toBe(false);
    expect(await setMapLayerDisplay(tx, layer.id, { height: 3 })).toBeUndefined();
    expect((await listMapLayers(tx)).map((l) => l.id)).not.toContain(layer.id);
    expect(await mapFeaturesNear(tx, layer.id, await near(), 100, { limit: 10 })).toBeUndefined();
  });

  it("refuses features that are not geometries, storing nothing", async () => {
    await tx.query("savepoint s");
    await expect(
      addMapLayer(tx, {
        kind: "vector",
        name: "Broken",
        srid: 25833,
        features: [{ geometry: { type: "Circle", coordinates: [0, 0] }, properties: {} }],
        source: { title: "broken.geojson" },
        person: PERSON,
      }),
    ).rejects.toThrow();
    await tx.query("rollback to savepoint s");
  });

  it("stores a facade image with its points, matches them anew and retires it", async () => {
    const at = await transformBetween(
      tx,
      [
        [x0, y0, 34],
        [x0 + 10, y0, 44],
      ],
      "database",
      4978,
    );
    const image = await addFacadeImage(tx, {
      name: "Courtyard facade",
      surface: "DEBE_test_wall",
      mediaType: "image/png",
      image: Uint8Array.from([137, 80, 78, 71]),
      width: 1000,
      height: 1000,
      points: [
        { image: [0, 1000], at: at[0] ?? [0, 0, 0] },
        { image: [1000, 0], at: at[1] ?? [0, 0, 0] },
      ],
      source: { kind: "survey", title: "facade.png", checksum: "sha256:img" },
      person: PERSON,
    });
    expect(image).toMatchObject({
      surface: "DEBE_test_wall",
      width: 1000,
      source: { kind: "survey" },
    });
    expect(image.points[1]?.at[0]).toBeCloseTo(at[1]?.[0] ?? 0, 3);
    const stored = await tx.query<{ points: { at: number[] }[] }>(
      "select points from epsq.facade_image where id = $1",
      [image.id],
    );
    expect(stored.rows[0]?.points[1]?.at[2]).toBeCloseTo(44, 3);
    expect((await listFacadeImages(tx, { surface: "DEBE_test_wall" })).map((i) => i.id)).toEqual([
      image.id,
    ]);
    expect([...((await facadeImageBytes(tx, image.id))?.bytes ?? [])]).toEqual([137, 80, 78, 71]);
    const moved = await setFacadePoints(tx, image.id, [
      { image: [10, 990], at: at[0] ?? [0, 0, 0] },
      { image: [990, 10], at: at[1] ?? [0, 0, 0] },
    ]);
    expect(moved?.points[0]?.image).toEqual([10, 990]);
    await tx.query("savepoint s");
    await expect(
      tx.query("update epsq.facade_image set surface_objectid = 'x' where id = $1", [image.id]),
    ).rejects.toThrow(/only points/);
    await tx.query("rollback to savepoint s");
    expect(await retireFacadeImage(tx, image.id, PERSON)).toBe(true);
    expect(await facadeImageBytes(tx, image.id)).toBeUndefined();
    expect(await setFacadePoints(tx, image.id, image.points)).toBeUndefined();
  });

  it("gives the model's, a terrain's and a reference's heights at a point", async () => {
    const layer = await vector();
    const point = await near();
    const terrain = await tx.query<{ id: string }>(
      `insert into epsq.terrain (name, source_id, srid, vertical_srid, west, north, cell_width,
         cell_height, column_count, row_count, heights, min_height, max_height, added_by)
       select 'Flat DTM', s.id, 25833, 7837, $1, $2, 10, 10, 2, 2, $3, 33, 33, a.id
         from epsq.source s, epsq.agent a
        where s.id = $4 and a.name = $5 and a.kind = 'person'
       returning id::text`,
      [
        x0 - 10,
        y0 + 20,
        Buffer.from(Float32Array.from([33, 33, 33, 33]).buffer),
        layer.source.id,
        PERSON,
      ],
    );
    const id = terrain.rows[0]?.id ?? "";
    const flat = {
      srid: 25833,
      west: x0 - 10,
      north: y0 + 20,
      cellWidth: 10,
      cellHeight: 10,
      columns: 2,
      rows: 2,
      heights: Float32Array.from([33, 33, 33, 33]),
    };
    const here = await heightsAt(tx, point, 3, async (asked) => (asked === id ? flat : undefined));
    expect(here.databaseSrid).toBe(25833);
    expect(here.at[2]).toBeCloseTo(34, 3);
    expect(here.terrains).toEqual([{ id, name: "Flat DTM", verticalSrid: 7837, height: 33 }]);
    // The point at 36.5 m; the polygon has no heights.
    expect(here.references).toMatchObject([{ layerId: layer.id, name: "Plots", index: 1 }]);
    expect(here.references[0]?.height).toBeCloseTo(36.5, 3);
  });
});
