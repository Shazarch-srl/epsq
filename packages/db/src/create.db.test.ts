/**
 * Created features (ADR-0012) against a real 3DCityDB (the dev stack), in a transaction that
 * is rolled back. Skipped when no database is configured: run with `pnpm test:db`.
 */
import type { NewFeature, NewPolygon } from "@epsq/core";
import {
  buildArea,
  buildBuilding,
  buildObject,
  buildTree,
  toFootprint,
  treeAttributes,
  type Vec3,
} from "@epsq/geometry";
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { writeCommit } from "./commit.ts";
import { getFeature } from "./features.ts";
import { loadRegistry } from "./metadata.ts";
import { seedBuilding } from "./test-support.ts";

const configured = process.env.PGHOST !== undefined;
const now = new Date("2026-12-03T12:00:00Z");
const CHANGE_SET = "00000000-0000-0000-0000-00000000c0de";
const PERSON = "00000000-0000-0000-0000-00000000ada0";
const FUNCTION_LIST =
  "http://www.sig3d.org/codelists/standard/building/2.0/_AbstractBuilding_function.xml";

/** A 10 × 8 m flat-roofed box, 6 m high, as the M2.2 kernel will build it: outward rings. */
function box(id: string): NewFeature {
  const [x, y, z, h] = [390000, 5820000, 34, 6];
  const foot: Vec3[] = [
    [x, y, z],
    [x + 10, y, z],
    [x + 10, y + 8, z],
    [x, y + 8, z],
  ];
  const ring = (points: Vec3[]): Vec3[] => [...points, points[0] as Vec3];
  const up = (p: Vec3): Vec3 => [p[0], p[1], p[2] + h];
  const polygon = (objectid: string, points: Vec3[]): NewPolygon => ({
    objectid,
    exterior: ring(points),
  });
  const surfaces: [string, NewPolygon][] = [
    ["con:GroundSurface", polygon(`${id}-ground-poly`, [...foot].reverse())],
    ["con:RoofSurface", polygon(`${id}-roof-poly`, foot.map(up))],
    ...foot.map((a, i): [string, NewPolygon] => {
      const b = foot[(i + 1) % foot.length] as Vec3;
      return ["con:WallSurface", polygon(`${id}-wall-${i}-poly`, [a, b, up(b), up(a)])];
    }),
  ];
  return {
    objectid: id,
    className: "bldg:Building",
    geometries: [
      {
        property: "core:lod2Solid",
        lod: "2",
        geometry: {
          type: "Solid",
          objectid: `${id}-solid`,
          shellObjectid: `${id}-shell`,
          polygons: surfaces.map(([, p]) => p),
        },
      },
    ],
    children: surfaces.map(([className, p]) => ({
      property: "core:boundary",
      feature: {
        objectid: p.objectid.replace(/-poly$/, ""),
        className,
        geometries: [
          {
            property: "core:lod2MultiSurface",
            lod: "2",
            geometry: { type: "MultiSurface", objectid: `${p.objectid}-ms`, polygons: [p] },
          },
        ],
        children: [],
      },
    })),
  };
}

describe.skipIf(!configured)("creating features on 3DCityDB", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;
  let registry: Registry;

  beforeAll(async () => {
    pool = new pg.Pool();
    registry = await loadRegistry(pool);
  });
  afterAll(() => pool?.end());
  beforeEach(async () => {
    tx = await pool.connect();
    await tx.query("begin");
    await tx.query(
      "insert into groma.agent (id, kind, name) values ($1, 'person', 'Ada Surveyor')",
      [PERSON],
    );
    await tx.query(
      `insert into groma.change_set (id, intent, status, author_id)
       values ($1, 'Add the new depot', 'validated', $2)`,
      [CHANGE_SET, PERSON],
    );
    await seedBuilding(tx);
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  const commit = (creations: NewFeature[], edits = new Map()) =>
    writeCommit(tx, registry, {
      changeSetId: CHANGE_SET,
      intent: "Add the new depot",
      committer: { id: PERSON, name: "Ada Surveyor" },
      edits,
      creations,
      reshapes: [],
      splits: [],
      merges: [],
      now,
    });
  const rows = async <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) =>
    (await tx.query<T>(sql, params)).rows;

  it("writes the feature tree with provenance and records each feature as created", async () => {
    const result = await commit([box("groma-test-depot")]);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.versions).toEqual([]);
    expect(result.created).toHaveLength(7);

    const features = await rows<Record<string, unknown>>(
      `select f.objectid, n.alias || ':' || o.classname as class, f.updating_person,
              f.lineage, f.creation_date = $1 as created_now, f.termination_date
         from citydb.feature f
         join citydb.objectclass o on o.id = f.objectclass_id
         join citydb.namespace n on n.id = o.namespace_id
        where f.objectid like 'groma-test-depot%' order by f.objectid`,
      [now.toISOString()],
    );
    expect(features.map((f) => [f.objectid, f.class])).toEqual([
      ["groma-test-depot", "bldg:Building"],
      ["groma-test-depot-ground", "con:GroundSurface"],
      ["groma-test-depot-roof", "con:RoofSurface"],
      ["groma-test-depot-wall-0", "con:WallSurface"],
      ["groma-test-depot-wall-1", "con:WallSurface"],
      ["groma-test-depot-wall-2", "con:WallSurface"],
      ["groma-test-depot-wall-3", "con:WallSurface"],
    ]);
    expect(features[0]).toMatchObject({
      updating_person: "Ada Surveyor",
      lineage: `groma:change_set:${CHANGE_SET}`,
      created_now: true,
      termination_date: null,
    });

    const ledger = await rows<{ kind: string; previous_feature_id: null }>(
      "select kind, previous_feature_id from groma.feature_change where change_set_id = $1",
      [CHANGE_SET],
    );
    expect(ledger).toHaveLength(7);
    expect(new Set(ledger.map((l) => `${l.kind} ${l.previous_feature_id}`))).toEqual(
      new Set(["create null"]),
    );
  });

  it("stores boundaries, solid and surfaces the way citydb-tool imports them", async () => {
    const result = await commit([box("groma-test-depot")]);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const building = result.created.find((c) => c.objectid === "groma-test-depot")?.id;

    const properties = await rows<Record<string, unknown>>(
      `select p.name, p.val_lod, p.val_relation_type, st_geometrytype(g.geometry) as geometry,
              g.geometry_properties->>'type' as type, g.feature_id = p.feature_id as owned
         from citydb.property p left join citydb.geometry_data g on g.id = p.val_geometry_id
        where p.feature_id = $1 order by p.name`,
      [building],
    );
    expect(properties).toEqual([
      ...Array(6).fill({
        name: "boundary",
        val_lod: null,
        val_relation_type: 1,
        geometry: null,
        type: null,
        owned: null,
      }),
      {
        name: "lod2Solid",
        val_lod: "2",
        val_relation_type: null,
        geometry: "ST_PolyhedralSurface",
        type: "9",
        owned: true,
      },
    ]);

    const [solid] = await rows<{ props: { children: { objectId: string }[] } }>(
      `select g.geometry_properties as props from citydb.property p
         join citydb.geometry_data g on g.id = p.val_geometry_id
        where p.feature_id = $1 and p.name = 'lod2Solid'`,
      [building],
    );
    const surfaces = await rows<{ type: string; polygon: string; srid: number }>(
      `select g.geometry_properties->>'type' as type,
              g.geometry_properties->'children'->0->>'objectId' as polygon, st_srid(g.geometry) as srid
         from citydb.feature f
         join citydb.property p on p.feature_id = f.id and p.name = 'lod2MultiSurface'
         join citydb.geometry_data g on g.id = p.val_geometry_id
        where f.objectid like 'groma-test-depot-%'`,
    );
    expect(surfaces).toHaveLength(6);
    expect(new Set(surfaces.map((s) => s.type))).toEqual(new Set(["8"]));
    // The shell repeats the surfaces' polygon ids; citydb-tool exports them as xlinks.
    expect(
      solid?.props.children
        .slice(1)
        .map((c) => c.objectId)
        .sort(),
    ).toEqual(surfaces.map((s) => s.polygon).sort());

    const [envelope] = await rows<{ wkt: string }>(
      "select st_astext(envelope) as wkt from citydb.feature where id = $1",
      [building],
    );
    expect(envelope?.wkt).toBe(
      "POLYGON Z ((390000 5820000 34,390010 5820000 34,390010 5820008 40,390000 5820008 40,390000 5820000 34))",
    );
  });

  it("applies edits to features created in the same change set", async () => {
    const edits = new Map([
      [
        "groma-test-depot",
        new Map([
          [
            "bldg:function",
            [{ type: "core:Code", value: "1000", qualifiers: { codeSpace: FUNCTION_LIST } }],
          ],
        ]),
      ],
    ]);
    const result = await commit([box("groma-test-depot")], edits);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const id = result.created.find((c) => c.objectid === "groma-test-depot")?.id ?? 0;
    const feature = await getFeature(tx, registry, id);
    expect(feature?.properties.filter((p) => p.name === "bldg:function")).toMatchObject([
      { value: "1000", definition: "residential building" },
    ]);
  });

  it("commits every building the building tool makes", async () => {
    const drawn = toFootprint([
      [390100, 5820100],
      [390112, 5820100],
      [390112, 5820108],
      [390100, 5820108],
    ]);
    if (!drawn.ok) throw new Error("expected a footprint");
    const roofs = [
      { lod: 1, roof: { type: "flat" } },
      { lod: 2, roof: { type: "flat" } },
      { lod: 2, roof: { type: "shed", ridgeHeight: 9 } },
      { lod: 2, roof: { type: "gable", ridgeHeight: 10 } },
      { lod: 2, roof: { type: "hip", ridgeHeight: 10 } },
    ] as const;
    const buildings = roofs.map(({ lod, roof }) => {
      const built = buildBuilding({
        objectid: `groma-test-${roof.type}-lod${lod}`,
        footprint: drawn.footprint,
        baseHeight: 34,
        eavesHeight: 6,
        lod,
        roof,
      });
      if (!built.ok) throw new Error(JSON.stringify(built.problems));
      return built.feature;
    });
    const result = await commit(buildings);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const solids = await rows<{ objectid: string; name: string; valid: boolean }>(
      `select f.objectid, p.name, st_isclosed(g.geometry) as valid
         from citydb.feature f
         join citydb.property p on p.feature_id = f.id and p.name like 'lod_Solid'
         join citydb.geometry_data g on g.id = p.val_geometry_id
        where f.objectid like 'groma-test-%-lod_' order by f.objectid`,
    );
    expect(solids).toEqual([
      { objectid: "groma-test-flat-lod1", name: "lod1Solid", valid: true },
      { objectid: "groma-test-flat-lod2", name: "lod2Solid", valid: true },
      { objectid: "groma-test-gable-lod2", name: "lod2Solid", valid: true },
      { objectid: "groma-test-hip-lod2", name: "lod2Solid", valid: true },
      { objectid: "groma-test-shed-lod2", name: "lod2Solid", valid: true },
    ]);
  });

  it("names the feature that contains a boundary surface", async () => {
    const result = await commit([box("groma-test-depot")]);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const building = result.created.find((c) => c.objectid === "groma-test-depot");
    const surface = result.created.find((c) => c.objectid !== "groma-test-depot");
    const detail = await getFeature(tx, registry, Number(surface?.id));
    expect(detail?.ancestors).toMatchObject([
      { id: Number(building?.id), objectid: "groma-test-depot", className: "bldg:Building" },
    ]);
    expect((await getFeature(tx, registry, Number(building?.id)))?.ancestors).toEqual([]);
  });

  it("refuses an objectid a current feature already has", async () => {
    const taken = { ...box("groma-test-depot"), objectid: "groma-test-building" };
    expect(await commit([taken])).toEqual({
      ok: false,
      error: { code: "objectid-taken", objectids: ["groma-test-building"] },
    });
  });

  it("refuses a property the class does not have", async () => {
    const depot = box("groma-test-depot");
    const roof = depot.children[1]?.feature as NewFeature;
    const solidRoof = {
      ...roof,
      geometries: [{ ...depot.geometries[0], property: "core:lod2Solid" }],
    };
    const wrong = {
      ...depot,
      children: [{ property: "core:boundary", feature: solidRoof as NewFeature }],
    };
    expect(await commit([wrong])).toMatchObject({
      ok: false,
      error: { code: "invalid-creation", objectid: "groma-test-depot-roof" },
    });
  });

  it("refuses a child the property cannot hold", async () => {
    const depot = box("groma-test-depot");
    const nested = {
      ...depot,
      children: [{ property: "core:boundary", feature: box("groma-test-annex") }],
    };
    expect(await commit([nested])).toMatchObject({
      ok: false,
      error: { code: "invalid-creation", objectid: "groma-test-depot" },
    });
  });
  it("writes a land use area from the area tool as a thematic surface with its multi-surface", async () => {
    const outline = toFootprint([
      [390100, 5820100],
      [390130, 5820100],
      [390130, 5820120],
      [390100, 5820120],
    ]);
    if (!outline.ok) throw new Error("test outline is valid");
    const area = buildArea({
      objectid: "groma-test-park",
      className: "luse:LandUse",
      outline: outline.footprint,
      height: 34,
      lod: 1,
    });
    if (!area.ok) throw new Error(area.problem);
    const result = await commit([area.feature]);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.created.map((c) => c.objectid)).toEqual(["groma-test-park"]);

    const stored = await rows<{ class: string; property: string; type: number }>(
      `select n.alias || ':' || o.classname as class, pn.alias || ':' || p.name as property,
              st_geometrytype(g.geometry) as type
         from citydb.feature f
         join citydb.objectclass o on o.id = f.objectclass_id
         join citydb.namespace n on n.id = o.namespace_id
         join citydb.property p on p.feature_id = f.id and p.val_geometry_id is not null
         join citydb.namespace pn on pn.id = p.namespace_id
         join citydb.geometry_data g on g.id = p.val_geometry_id
        where f.objectid = 'groma-test-park'`,
    );
    expect(stored).toEqual([
      { class: "luse:LandUse", property: "core:lod1MultiSurface", type: "ST_MultiPolygon" },
    ]);
  });

  it("writes a tree with its sizes, a bench and an LoD 0 water body from the R17 tools", async () => {
    const at: Vec3 = [390200, 5820200, 34];
    const tree = { objectid: "groma-test-lime", at, height: 12, trunkDiameter: 0.5 } as const;
    const lime = buildTree({ ...tree, crownDiameter: 8, crown: "round" });
    const bench = buildObject({
      objectid: "groma-test-bench",
      className: "frn:CityFurniture",
      at: [390205, 5820200, 34],
      shape: { kind: "box", width: 1.8, depth: 0.6, height: 0.45, rotation: 30 },
    });
    const outline = toFootprint([
      [390210, 5820210],
      [390240, 5820210],
      [390240, 5820230],
      [390210, 5820230],
    ]);
    if (!outline.ok || !lime.ok || !bench.ok) throw new Error("test inputs are valid");
    const pond = buildArea({
      objectid: "groma-test-pond",
      className: "wtr:WaterBody",
      outline: outline.footprint,
      height: 33.5,
      lod: 0,
    });
    if (!pond.ok) throw new Error(pond.problem);
    const sizes = treeAttributes({ ...tree, crownDiameter: 8, crown: "round" });
    const edits = new Map([["groma-test-lime", new Map(sizes.map(([name, v]) => [name, [v]]))]]);
    const result = await commit([lime.feature, bench.feature, pond.feature], edits);
    if (!result.ok) throw new Error(JSON.stringify(result.error));

    const stored = await rows<{ objectid: string; property: string; type: string }>(
      `select f.objectid, pn.alias || ':' || p.name as property,
              st_geometrytype(g.geometry) as type
         from citydb.feature f
         join citydb.property p on p.feature_id = f.id and p.val_geometry_id is not null
         join citydb.namespace pn on pn.id = p.namespace_id
         join citydb.geometry_data g on g.id = p.val_geometry_id
        where f.objectid in ('groma-test-lime', 'groma-test-bench', 'groma-test-pond')
        order by f.objectid`,
    );
    expect(stored).toEqual([
      { objectid: "groma-test-bench", property: "core:lod2Solid", type: "ST_PolyhedralSurface" },
      { objectid: "groma-test-lime", property: "core:lod2Solid", type: "ST_PolyhedralSurface" },
      { objectid: "groma-test-pond", property: "core:lod0MultiSurface", type: "ST_MultiPolygon" },
    ]);
    const measures = await rows<{ name: string; value: number; uom: string }>(
      `select p.name, p.val_double as value, p.val_uom as uom
         from citydb.property p join citydb.feature f on f.id = p.feature_id
        where f.objectid = 'groma-test-lime' and p.val_double is not null order by p.name`,
    );
    expect(measures).toEqual([
      { name: "crownDiameter", value: 8, uom: "m" },
      { name: "height", value: 12, uom: "m" },
      { name: "trunkDiameter", value: 0.5, uom: "m" },
    ]);
  });
});
