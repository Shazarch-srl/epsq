import type { AddBuildingPartsParams, NewFeature } from "@epsq/core";
import {
  assembleBuilding,
  BUILDING_CLASS,
  BUILDING_PARTS,
  buildBuilding,
  buildBuildingPart,
  extendBuilding,
  toFootprint,
} from "@epsq/geometry";
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildingPartsSource } from "./building-parts.ts";
import { writeCommit } from "./commit.ts";
import { loadRegistry } from "./metadata.ts";

const CREATE = "00000000-0000-0000-0000-0000000b1d01";
const EXTEND = "00000000-0000-0000-0000-0000000b1d02";
// Its own person and ids: database tests run in parallel transactions, and these are long.
const PERSON = "00000000-0000-0000-0000-0000000b1da0";
const ROOT = "epsq-test-compound-building";
const WEST = `${ROOT}-west`;
const EAST = `${ROOT}-east`;
const NORTH = `${ROOT}-north`;
const TERRAIN_CURVE = "lod2TerrainIntersectionCurve";
const CURVE_WKT = "MULTILINESTRING Z ((390000 5820000 34,390010 5820000 35,390010 5820010 34))";
const CURVE_METADATA = {
  type: 4,
  objectId: `${ROOT}-terrain`,
  children: [{ type: 3, objectId: `${ROOT}-terrain-line`, geometryIndex: 0 }],
};

function blockInput(objectid: string, dx: number, dy: number, w: number, d: number, h: number) {
  const x = 390000 + dx;
  const y = 5820000 + dy;
  const input = toFootprint([
    [x, y],
    [x + w, y],
    [x + w, y + d],
    [x, y + d],
  ]);
  if (!input.ok) throw new Error("Bad test footprint");
  return {
    objectid,
    footprint: input.footprint,
    baseHeight: 34,
    eavesHeight: h,
    roof: { type: "flat" as const },
  };
}

function block(objectid: string, dx: number, dy: number, w: number, d: number, h: number) {
  const part = buildBuildingPart(blockInput(objectid, dx, dy, w, d, h));
  if (!part.ok) throw new Error("Bad test part");
  return part.feature;
}

describe.skipIf(process.env.PGHOST === undefined)("building parts in 3DCityDB", () => {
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
    await tx.query("insert into epsq.agent (id,kind,name) values ($1,'person','Bea Builder')", [
      PERSON,
    ]);
    await tx.query(
      "insert into epsq.change_set (id,intent,status,author_id) values ($1,'Create','validated',$3),($2,'Extend','validated',$3)",
      [CREATE, EXTEND, PERSON],
    );
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  function commit(changeSetId: string, input: Partial<Parameters<typeof writeCommit>[2]>) {
    return writeCommit(tx, registry, {
      changeSetId,
      intent: "Test",
      committer: { id: PERSON, name: "Bea Builder" },
      edits: new Map(),
      creations: [],
      reshapes: [],
      splits: [],
      merges: [],
      now: new Date(changeSetId === CREATE ? "2026-12-06T10:00:00Z" : "2026-12-06T11:00:00Z"),
      ...input,
    });
  }

  async function create(feature: NewFeature) {
    const written = await commit(CREATE, { creations: [feature] });
    if (!written.ok) throw new Error(JSON.stringify(written.error));
    const version = written.created.find((r) => r.objectid === ROOT)?.id;
    if (version === undefined) throw new Error("No building was written");
    return version;
  }

  async function proposed(
    version: number,
    ...parts: NewFeature[]
  ): Promise<AddBuildingPartsParams> {
    const source = await buildingPartsSource(tx, registry, version);
    if (!source.ok) throw new Error(source.problem);
    const made = extendBuilding(source.snapshot, parts, true);
    if (!made.ok) throw new Error(made.problem);
    return { feature: made.feature, baseVersion: version, parts, virtual: true };
  }

  const partIds = async (version: number) => {
    const source = await buildingPartsSource(tx, registry, version);
    if (!source.ok) throw new Error(source.problem);
    return source.snapshot.members.map(({ feature }) => feature.objectid);
  };

  async function seedTerrainCurve(version: number) {
    await tx.query(
      `with curve as (
         insert into citydb.geometry_data (feature_id, geometry, geometry_properties)
         select $1, st_geomfromtext($2, srid), $3::jsonb from citydb.database_srs
         returning id
       )
       insert into citydb.property (feature_id, namespace_id, datatype_id, name, val_geometry_id, val_lod)
       select $1, n.id, d.id, $4, curve.id, '2'
         from curve cross join citydb.namespace n
         join citydb.datatype d on d.namespace_id = n.id and d.typename = 'GeometryProperty'
        where n.alias = 'core'`,
      [version, CURVE_WKT, JSON.stringify(CURVE_METADATA), TERRAIN_CURVE],
    );
  }

  async function terrainCurves(versions: readonly number[]) {
    const { rows } = await tx.query<{
      feature: number;
      owner: number;
      id: string;
      coords: string;
      metadata: unknown;
      lod: string;
    }>(
      `select p.feature_id::int as feature, g.feature_id::int as owner, g.id::text,
              encode(st_asewkb(g.geometry), 'hex') as coords, g.geometry_properties as metadata,
              p.val_lod as lod
         from citydb.property p join citydb.geometry_data g on g.id = p.val_geometry_id
         join citydb.namespace n on n.id = p.namespace_id
        where p.feature_id = any($1::bigint[]) and n.alias = 'core' and p.name = $2
        order by p.feature_id`,
      [versions, TERRAIN_CURVE],
    );
    return rows;
  }

  it("moves an existing building envelope into its first part on the new version only", async () => {
    const original = block(ROOT, 0, 0, 10, 10, 10);
    const version = await create({ ...original, className: BUILDING_CLASS });
    const planned = await proposed(version, block(EAST, 10, 2, 5, 6, 6));
    const written = await commit(EXTEND, { buildingParts: [planned] });
    if (!written.ok) throw new Error(JSON.stringify(written.error));
    const latest = written.versions.find((r) => r.objectid === ROOT)?.newId;
    if (latest === undefined) throw new Error("No new building version");
    expect(await partIds(latest)).toEqual([`${EAST}-main`, EAST]);
    expect(written.versions.map((r) => r.objectid)).toContain(`${ROOT}-wall-2`);
    const owners = await tx.query<{ id: number }>(
      `select p.feature_id::int as id from citydb.property p join citydb.feature f on f.id = p.val_feature_id
        where f.objectid = $1 and f.termination_date is not null and p.name = 'boundary'`,
      [`${ROOT}-wall-2`],
    );
    expect(owners.rows).toEqual([{ id: version }]);
    expect((await buildingPartsSource(tx, registry, version)).ok).toBe(false);
  }, 20_000);

  it("adds parts to a bridge as bridge parts, as the registry relates them", async () => {
    const original = block(ROOT, 0, 0, 10, 10, 10);
    const version = await create({ ...original, className: "brid:Bridge" });
    const planned = await proposed(version, block(EAST, 10, 2, 5, 6, 6));
    const written = await commit(EXTEND, { buildingParts: [planned] });
    if (!written.ok) throw new Error(JSON.stringify(written.error));
    const latest = written.versions.find((r) => r.objectid === ROOT)?.newId;
    if (latest === undefined) throw new Error("No new bridge version");
    const source = await buildingPartsSource(tx, registry, latest);
    if (!source.ok) throw new Error(source.problem);
    expect(source.snapshot.relation.part).toBe("brid:BridgePart");
    expect(source.snapshot.members.map(({ feature }) => feature.className)).toEqual([
      "brid:BridgePart",
      "brid:BridgePart",
    ]);
  }, 20_000);

  it("refuses parts for a construction whose class has none of its own kind", async () => {
    const original = block(ROOT, 0, 0, 10, 10, 10);
    const version = await create({ ...original, className: "con:OtherConstruction" });
    expect(await buildingPartsSource(tx, registry, version)).toMatchObject({
      ok: false,
      problem: expect.stringContaining("parts of its own kind"),
    });
  });

  it("preserves the LoD 2 terrain intersection curve on the part that inherits the envelope", async () => {
    const original = block(ROOT, 0, 0, 10, 10, 10);
    const version = await create({ ...original, className: BUILDING_CLASS });
    await seedTerrainCurve(version);
    const [curve] = await terrainCurves([version]);
    if (curve === undefined) throw new Error("No terrain curve was seeded");
    expect(await buildingPartsSource(tx, registry, version)).toMatchObject({
      ok: true,
      movesTerrainIntersectionCurve: true,
    });

    const planned = await proposed(version, block(EAST, 10, 2, 5, 6, 6));
    const written = await commit(EXTEND, { buildingParts: [planned] });
    if (!written.ok) throw new Error(JSON.stringify(written.error));
    const latest = written.versions.find((r) => r.objectid === ROOT)?.newId;
    const main = written.created.find((r) => r.objectid === `${EAST}-main`)?.id;
    const added = written.created.find((r) => r.objectid === EAST)?.id;
    if (latest === undefined || main === undefined || added === undefined)
      throw new Error("The extended building was not written");

    const curves = await terrainCurves([version, latest, main, added]);
    expect(curves).toEqual([
      curve,
      { ...curve, feature: main, owner: main, id: expect.any(String) },
    ]);
    expect(curves[1]?.id).not.toBe(curve.id);
    expect(await partIds(latest)).toEqual([`${EAST}-main`, EAST]);
  }, 20_000);

  it("identifies the additional geometry that blocks adding a first part", async () => {
    const original = block(ROOT, 0, 0, 10, 10, 10);
    const simplified = buildBuilding({
      ...blockInput(`${ROOT}-simplified`, 0, 0, 10, 10, 10),
      lod: 1,
    });
    if (!simplified.ok) throw new Error("Bad simplified test building");
    const version = await create({
      ...original,
      className: BUILDING_CLASS,
      geometries: [...original.geometries, ...simplified.feature.geometries],
    });
    await seedTerrainCurve(version);

    expect(await buildingPartsSource(tx, registry, version)).toMatchObject({
      ok: false,
      properties: ["core:lod1Solid"],
    });
  });

  it("refuses a building without a ground surface before a part is drawn, naming its base", async () => {
    const original = block(ROOT, 0, 0, 10, 10, 10);
    // As the Berlin LoD 2 data models bridges: one closed shell, every surface a wall.
    const wall = original.children.find((c) => c.feature.objectid.includes("-wall-"))?.feature;
    if (wall === undefined) throw new Error("Bad test building");
    const version = await create({
      ...original,
      className: BUILDING_CLASS,
      children: original.children.map((c) => ({
        ...c,
        feature: { ...c.feature, className: wall.className },
      })),
    });

    const ground = original.children.find((c) => c.feature.objectid.includes("-ground"));
    expect(await buildingPartsSource(tx, registry, version)).toEqual({
      ok: false,
      problem: expect.stringMatching(
        /^It cannot become its first part\. Its base, a level polygon facing down/,
      ),
      remedy: { kind: "classify-base", base: ground?.feature.objectid },
    });
  });

  it("writes a newly composed building and later extends it without replacing the other parts", async () => {
    const initial = assembleBuilding(
      ROOT,
      [],
      [block(WEST, 0, 0, 10, 10, 10), block(EAST, 10, 0, 5, 10, 6)],
      true,
    );
    if (!initial.ok) throw new Error(initial.problem);
    const version = await create(initial.feature);
    expect(await partIds(version)).toEqual([WEST, EAST]);
    const planned = await proposed(version, block(NORTH, 0, 10, 7, 4, 6));
    const written = await commit(EXTEND, {
      buildingParts: [planned],
      edits: new Map([
        [NORTH, new Map([["core:name", [{ type: "core:Code", value: "North wing" }]]])],
      ]),
    });
    if (!written.ok) throw new Error(JSON.stringify(written.error));
    const latest = written.versions.find((r) => r.objectid === ROOT)?.newId;
    if (latest === undefined) throw new Error("No new building version");
    expect(await partIds(latest)).toEqual([WEST, EAST, NORTH]);
    expect(written.created.map((r) => r.objectid)).toContain(NORTH);
    expect(written.versions.map((r) => r.objectid)).toContain(EAST);
    expect(planned.feature.children.every((c) => c.property === BUILDING_PARTS.property)).toBe(
      true,
    );
    const names = await tx.query<{ val_string: string }>(
      `select p.val_string from citydb.property p join citydb.feature f on f.id = p.feature_id
        where f.objectid = $1 and p.name = 'name' and f.termination_date is null`,
      [NORTH],
    );
    expect(names.rows).toEqual([{ val_string: "North wing" }]);
  }, 20_000);

  it("refuses a stale building version before making copies", async () => {
    const original = block(ROOT, 0, 0, 10, 10, 10);
    const version = await create({ ...original, className: BUILDING_CLASS });
    const planned = await proposed(version, block(EAST, 10, 0, 5, 10, 6));
    const written = await commit(EXTEND, {
      buildingParts: [{ ...planned, baseVersion: version + 1 }],
    });
    expect(written).toEqual({ ok: false, error: { code: "changed-meanwhile" } });
    expect((await buildingPartsSource(tx, registry, version)).ok).toBe(true);
  }, 20_000);
});
