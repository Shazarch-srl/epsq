/**
 * Footprints from a GeoJSON file become LoD 1 buildings in a validated, sourced draft, against
 * the dev 3DCityDB; a person commits them. Rolled back afterwards. Run with `pnpm test:db`.
 */

import { FOOTPRINT_IMPORT } from "@epsq/core";
import { getFeature, groundIn, loadRegistry, reprojectPlan } from "@epsq/db";
import { NO_PROFILE } from "@epsq/validation";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { createEditing } from "./editing.ts";
import type { ReadStore } from "./reads.ts";
import { savepointTransact } from "./transaction.ts";

const configured = process.env.PGHOST !== undefined;

/** Two blocks on an empty lot of the dev data (EPSG:25833), the second without a height. */
const blocks = {
  type: "FeatureCollection",
  crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::25833" } },
  features: [0, 20].map((dx, i) => ({
    type: "Feature",
    id: `block-${i + 1}`,
    properties: i === 0 ? { name: "Block A", hoehe: "11.5" } : { name: "Block B" },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [393300 + dx, 5819750],
          [393312 + dx, 5819750],
          [393312 + dx, 5819760],
          [393300 + dx, 5819760],
          [393300 + dx, 5819750],
        ],
      ],
    },
  })),
};

describe.skipIf(!configured)("footprints from GeoJSON become a sourced draft", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;

  beforeAll(async () => {
    pool = new pg.Pool();
    tx = await pool.connect();
    await tx.query("begin");
  });
  afterAll(async () => {
    await tx?.query("rollback");
    tx?.release();
    await pool?.end();
  });

  it("inspects, imports with a height from the file, and the person commits", async () => {
    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      // Own prefix and person: database tests run in parallel transactions (see m2-exit).
      newId: () => `00000000-0000-4000-8006-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 4, 16, ids)),
    });
    const store = {
      registry,
      srid: 25833,
      profile: NO_PROFILE,
      reproject: (points, srid) => reprojectPlan(tx, points, srid),
      groundIn: (box) => groundIn(tx, box),
    } as Partial<ReadStore> as ReadStore;
    let suffix = 0;
    const app = createApp({
      version: "test",
      store,
      editing,
      identify: () => "Fritz Footprint",
      newId: () => `fp-test-${++suffix}`,
    });
    const form = (fields: Record<string, string>) => {
      const body = new FormData();
      body.set("file", new File([JSON.stringify(blocks)], "blocks.geojson"));
      for (const [k, v] of Object.entries(fields)) body.set(k, v);
      return { method: "POST", body };
    };

    const inspected = (await (
      await app.request("/imports/footprints/inspect", form({}))
    ).json()) as {
      crs: string;
      ground?: number;
      footprints: { index: number; label: string; area: number; numbers: object }[];
      skipped: unknown[];
    };
    expect(inspected.crs).toBe("EPSG:25833");
    expect(inspected.skipped).toEqual([]);
    expect(inspected.footprints.map((f) => [f.label, f.area])).toEqual([
      ["Block A", 120],
      ["Block B", 120],
    ]);
    expect(inspected.footprints[0]?.numbers).toEqual({ hoehe: 11.5 });

    // Block B has no height in the file: asking for it from the file is refused, saying why.
    const refused = await app.request(
      "/imports/footprints",
      form({
        mapping: JSON.stringify({ include: [0, 1], height: { property: "hoehe" }, ground: 36 }),
      }),
    );
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ details: ["Block B: no hoehe."] });

    const response = await app.request(
      "/imports/footprints",
      form({
        mapping: JSON.stringify({ include: [0], height: { property: "hoehe" }, ground: 36 }),
        intent: "Block A from the cadastre extract",
      }),
    );
    expect(response.status).toBe(200);
    const drafted = (await response.json()) as {
      changeSet: {
        id: string;
        status: string;
        intent: string;
        operations: { name: string; params: { generator?: { tool: string; inputs: object } } }[];
      };
      findings: unknown[];
      created: string[];
    };
    expect(drafted.findings).toEqual([]);
    expect(drafted.changeSet.status).toBe("validated");
    expect(drafted.changeSet.intent).toBe("Block A from the cadastre extract");
    expect(drafted.created).toEqual(["epsq-fp-test-2"]);
    const generator = drafted.changeSet.operations[0]?.params.generator;
    expect(generator?.tool).toBe(FOOTPRINT_IMPORT.tool);
    expect(generator?.inputs).toMatchObject({
      baseHeight: 36,
      eavesHeight: 11.5,
      roof: "flat",
      lod: 1,
      feature: 0,
      featureId: "block-1",
      file: expect.stringMatching(/^sha256:/),
    });

    const sourced = await tx.query<{ title: string; kind: string; crs: string }>(
      `select s.title, s.kind, s.crs from epsq.change_set_source cs
         join epsq.source s on s.id = cs.source_id where cs.change_set_id = $1`,
      [drafted.changeSet.id],
    );
    expect(sourced.rows).toEqual([{ title: "blocks.geojson", kind: "dataset", crs: "EPSG:25833" }]);

    const committed = await editing.commit("Fritz Footprint", drafted.changeSet.id);
    if (!committed.ok) throw new Error(committed.error);
    const id = committed.value.created.find((c) => c.objectid === "epsq-fp-test-2")?.id;
    const feature = await getFeature(tx, registry, Number(id));
    expect(feature?.className).toBe("bldg:Building");
    // The file names the block: the building takes the name.
    expect(feature?.name).toBe("Block A");
    const envelope = await tx.query<{ zmin: number; zmax: number }>(
      "select st_zmin(envelope) as zmin, st_zmax(envelope) as zmax from citydb.feature where id = $1",
      [id],
    );
    expect(envelope.rows[0]).toEqual({ zmin: 36, zmax: 47.5 });
  }, 60_000);

  it("imports a block with a courtyard as one closed, valid building", async () => {
    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      newId: () => `00000000-0000-4000-8008-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 4, 18, ids)),
    });
    const store = { registry, srid: 25833, profile: NO_PROFILE } as Partial<ReadStore> as ReadStore;
    const app = createApp({
      version: "test",
      store,
      editing,
      identify: () => "Hof Hofmann",
      newId: () => "courtyard",
    });
    const square = (x: number, y: number, size: number) => [
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
      [x, y],
    ];
    const body = new FormData();
    body.set(
      "file",
      new File(
        [
          JSON.stringify({
            type: "Feature",
            crs: blocks.crs,
            properties: { name: "Hofblock" },
            geometry: {
              type: "Polygon",
              coordinates: [square(393400, 5819750, 30), square(393410, 5819760, 10)],
            },
          }),
        ],
        "hof.geojson",
      ),
    );
    body.set("mapping", JSON.stringify({ include: [0], height: { value: 15 }, ground: 36 }));
    const response = await app.request("/imports/footprints", { method: "POST", body });
    const drafted = (await response.json()) as {
      changeSet: { id: string; status: string };
      findings: unknown[];
    };
    expect(response.status).toBe(200);
    expect(drafted.findings).toEqual([]);
    expect(drafted.changeSet.status).toBe("validated");

    const committed = await editing.commit("Hof Hofmann", drafted.changeSet.id);
    if (!committed.ok) throw new Error(committed.error);
    const id = committed.value.created.find((c) => c.objectid === "epsq-courtyard")?.id;
    const solid = await tx.query<{ polygons: number; interiors: number }>(
      `select count(*)::int as polygons, sum(st_numinteriorrings(d.geom))::int as interiors
         from citydb.geometry_data g, st_dump(g.geometry) d where g.feature_id = $1`,
      [id],
    );
    // Ground, 4 outer and 4 courtyard walls, roof; ground and roof have the courtyard cut out.
    expect(solid.rows[0]).toEqual({ polygons: 10, interiors: 2 });
  }, 60_000);

  it("imports through MCP for a model, the ground from the file's heights", async () => {
    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      newId: () => `00000000-0000-4000-8007-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 4, 17, ids)),
    });
    const store = {
      registry,
      srid: 25833,
      profile: NO_PROFILE,
      reproject: (points, srid) => reprojectPlan(tx, points, srid),
      groundIn: (box) => groundIn(tx, box),
    } as Partial<ReadStore> as ReadStore;
    const app = createApp({
      version: "test",
      store,
      editing,
      identify: () => "Greta Geo",
      newId: () => "mcp-fp",
    });
    // Block B again, with a height at every corner, and a point that is skipped.
    const feature = blocks.features[1] as (typeof blocks.features)[number];
    const ring = feature.geometry.coordinates[0]?.map(([x = 0, y = 0]) => [x, y, 35.5]);
    const geojson = {
      ...blocks,
      features: [
        { ...feature, geometry: { type: "Polygon", coordinates: [ring] } },
        { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [0, 0] } },
      ],
    };
    const response = await app.request("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "map_import",
          arguments: {
            model: { provider: "test", id: "test-model-3" },
            instruction: "Import block B, 9 m high.",
            geojson,
            height: { value: 9 },
          },
        },
      }),
    });
    const { result } = (await response.json()) as {
      result: {
        isError?: boolean;
        content: { text: string }[];
        structuredContent: {
          changeSet: { status: string; id: string };
          created: string[];
          skipped: { index: number }[];
        };
      };
    };
    expect(result.isError, result.content[0]?.text).toBeUndefined();
    expect(result.structuredContent.changeSet.status).toBe("validated");
    expect(result.structuredContent.created).toEqual(["epsq-mcp-fp"]);
    expect(result.structuredContent.skipped.map((s) => s.index)).toEqual([1]);
    const operation = await tx.query<{ params: { generator: { inputs: object } } }>(
      "select params from epsq.operation where change_set_id = $1",
      [result.structuredContent.changeSet.id],
    );
    expect(operation.rows[0]?.params.generator.inputs).toMatchObject({
      baseHeight: 35.5,
      eavesHeight: 9,
    });
  }, 60_000);
});
