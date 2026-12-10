/**
 * Textures (ADR-0025) against a real 3DCityDB (the dev stack), in a transaction that is rolled
 * back: a rectified facade image laid on a wall as a texture, kept on the rings an opening
 * or a split makes, and taken off. Skipped when no database is configured: run with
 * `pnpm test:db`.
 */
import type { NewFeature } from "@epsq/core";
import {
  buildBuilding,
  type Opening,
  readPart,
  shapeOpenings,
  splitPart,
  toFootprint,
  type Vec2,
  type Vec3,
} from "@epsq/geometry";
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readTexturedPolygons, readTextureImage, readThemes } from "./appearances.ts";
import { writeCommit } from "./commit.ts";
import { loadRegistry } from "./metadata.ts";
import { containedSurfaces, featureShell } from "./surfaces.ts";
import { readStoredTextures } from "./textures.ts";

const configured = process.env.PGHOST !== undefined;
const PERSON = "00000000-0000-0000-0000-00000000e1a1";
const SETS = [1, 2, 3, 4].map((i) => `00000000-0000-0000-0000-0000000e1e0${i}`);
const times = [10, 11, 12, 13].map((h) => new Date(`2026-12-09T${h}:00:00Z`));
const ID = "epsq-test-textures";
const SOUTH = `${ID}-wall-1`;
const THEME = "Facade photos";
const [X, Y, BASE, TOP] = [390000, 5820000, 34, 40];

/** A 12 × 8 m flat-roofed building, 6 m high; its first wall faces south. */
function building(): NewFeature {
  const footprint = toFootprint([
    [X, Y],
    [X + 12, Y],
    [X + 12, Y + 8],
    [X, Y + 8],
  ]);
  if (!footprint.ok) throw new Error("bad footprint");
  const built = buildBuilding({
    objectid: ID,
    footprint: footprint.footprint,
    baseHeight: BASE,
    eavesHeight: TOP - BASE,
    lod: 2,
    roof: { type: "flat" },
  });
  if (!built.ok) throw new Error("bad building");
  return built.feature;
}

const window1: Opening = {
  objectid: `${ID}-window`,
  kind: "window",
  offset: 2,
  sill: 1,
  width: 1.2,
  height: 1.5,
};

/** The south wall seen from the south, 100 px per metre: its corners, pixel and place. */
const rectified: { image: Vec2; at: Vec3 }[] = [
  { image: [0, 0], at: [X, Y, TOP] },
  { image: [1200, 0], at: [X + 12, Y, TOP] },
  { image: [0, 600], at: [X, Y, BASE] },
  { image: [1200, 600], at: [X + 12, Y, BASE] },
];
/** A photo taken at an angle: its points follow a homography, not an affine map. */
const photo = rectified.map((p, i) => ({
  ...p,
  image: [p.image[0], p.image[1] + (i === 1 ? 80 : 0)] as Vec2,
}));

describe.skipIf(!configured)("textures on 3DCityDB", () => {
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
      "insert into epsq.agent (id, kind, name) values ($1, 'person', 'Ada Surveyor')",
      [PERSON],
    );
    for (const id of SETS) {
      await tx.query(
        `insert into epsq.change_set (id, intent, status, author_id)
         values ($1, 'test', 'validated', $2)`,
        [id, PERSON],
      );
    }
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  const commit = (i: number, input: Partial<Parameters<typeof writeCommit>[2]>) =>
    writeCommit(tx, registry, {
      changeSetId: SETS[i] as string,
      intent: "test",
      committer: { id: PERSON, name: "Ada Surveyor" },
      edits: new Map(),
      creations: [],
      reshapes: [],
      splits: [],
      merges: [],
      now: times[i] as Date,
      ...input,
    });
  /** A facade image of the south wall, as R6 stores one. */
  const store = async (points: typeof rectified) => {
    const { rows } = await tx.query<{ id: string }>(
      `with s as (insert into epsq.source (kind, title) values ('derived', 'south.jpg, rectified')
                  returning id)
       insert into epsq.facade_image (name, source_id, surface_objectid, media_type, image, width,
              height, points, added_by)
       select 'South facade', s.id, $1, 'image/jpeg', '\\xffd8ffe0'::bytea, 1200, 600, $2, $3
         from s returning id::text`,
      [SOUTH, JSON.stringify(points), PERSON],
    );
    return rows[0]?.id as string;
  };
  const currentId = async (objectid = ID) => {
    const { rows } = await tx.query<{ id: string }>(
      "select id::text from citydb.feature where objectid = $1 and termination_date is null",
      [objectid],
    );
    return rows[0]?.id as string;
  };
  /** Texture coordinates of the current version's polygons, by feature, LoD and polygon. */
  const mapped = async (top = ID) =>
    (
      await tx.query<{
        objectid: string;
        lod: string;
        theme: string;
        mapping: Record<string, Vec2[][]>;
      }>(
        `with recursive tree (id) as (
           select $1::bigint
           union
           select p.val_feature_id from tree t join citydb.property p on p.feature_id = t.id
            where p.val_relation_type = 1)
         select f.objectid, gp.val_lod as lod, a.theme, m.texture_mapping as mapping
           from tree t
           join citydb.feature f on f.id = t.id
           join citydb.property gp on gp.feature_id = t.id and gp.val_geometry_id is not null
           join citydb.surface_data_mapping m on m.geometry_data_id = gp.val_geometry_id
           join citydb.appear_to_surface_data x on x.surface_data_id = m.surface_data_id
           join citydb.appearance a on a.id = x.appearance_id and a.feature_id = $1
          order by f.objectid, gp.val_lod`,
        [await currentId(top)],
      )
    ).rows;
  const sOf = (mapping: Record<string, Vec2[][]>) =>
    Object.values(mapping).flatMap((rings) => (rings[0] ?? []).map((p) => p[0]));
  const lay = (image?: string) => ({
    textures: [{ objectid: SOUTH, theme: THEME, ...(image === undefined ? {} : { image }) }],
  });

  it("lays a rectified image on a wall as a texture of the building's appearance", async () => {
    const created = await commit(0, { creations: [building()] });
    if (!created.ok) throw new Error(JSON.stringify(created.error));
    const laid = await commit(1, lay(await store(rectified)));
    if (!laid.ok) throw new Error(JSON.stringify(laid.error));

    const [wall, ...others] = await mapped();
    expect(others).toEqual([]);
    expect(wall).toMatchObject({ objectid: SOUTH, lod: "2", theme: THEME });
    const corners = Object.values(wall?.mapping ?? {})[0]?.[0] ?? [];
    expect(corners).toHaveLength(5);
    for (const [s, t] of corners) {
      expect([0, 1].some((v) => Math.abs(s - v) < 1e-6)).toBe(true);
      expect([0, 1].some((v) => Math.abs(t - v) < 1e-6)).toBe(true);
    }
    // Stored as 3DCityDB stores a CityGML ParameterizedTexture, held by the building.
    const { rows } = await tx.query(
      `select o.classname, i.mime_type, length(i.image_data) as bytes, p.name
         from citydb.appearance a
         join citydb.property p on p.val_appearance_id = a.id and p.feature_id = a.feature_id
         join citydb.appear_to_surface_data x on x.appearance_id = a.id
         join citydb.surface_data d on d.id = x.surface_data_id
         join citydb.objectclass o on o.id = d.objectclass_id
         join citydb.tex_image i on i.id = d.tex_image_id
        where a.feature_id = $1 and a.is_global = 0`,
      [await currentId()],
    );
    expect(rows).toEqual([
      { classname: "ParameterizedTexture", mime_type: "image/jpeg", bytes: 4, name: "appearance" },
    ]);
    // What the 3D view reads: the theme, the textured polygon Earth-centred, the image.
    expect(await readThemes(tx)).toContainEqual({ theme: THEME, features: 1 });
    const bbox = [X - 1, Y - 1, X + 13, Y + 9] as const;
    const [polygon, ...more] = await readTexturedPolygons(tx, { bbox, theme: THEME, limit: 10 });
    expect(more).toEqual([]);
    expect(polygon?.coordinates).toEqual(Object.values(wall?.mapping ?? {})[0]);
    expect(Math.hypot(...(polygon?.rings[0]?.[0] ?? [0, 0, 0]))).toBeGreaterThan(6e6);
    const image = await readTextureImage(tx, polygon?.image ?? "");
    expect(image?.mediaType).toBe("image/jpeg");
    expect(await readTexturedPolygons(tx, { bbox, theme: "Other", limit: 10 })).toEqual([]);
  });

  it("keeps the texture on the rings an opening makes, the opening included", async () => {
    await commit(0, { creations: [building()] });
    await commit(1, lay(await store(rectified)));
    const shell = await featureShell(tx, Number(await currentId()));
    if (shell === undefined) throw new Error("no shell");
    let n = 0;
    const made = shapeOpenings({
      objectid: ID,
      className: "bldg:Building",
      shell,
      openings: new Map([[SOUTH, [window1]]]),
      newId: () => `${ID}-g${++n}`,
    });
    if (!made.ok) throw new Error(JSON.stringify(made.problems));
    const cut = await commit(2, { reshapes: [made.feature] });
    if (!cut.ok) throw new Error(JSON.stringify(cut.error));

    const rows = await mapped();
    expect(rows.map((r) => [r.objectid, r.lod])).toEqual([
      [SOUTH, "2"],
      [SOUTH, "3"],
      [window1.objectid, "3"],
    ]);
    // The window lies 2 to 3.2 m from one end of the 12 m wall, wherever the tool counts from.
    const s = sOf(rows[2]?.mapping ?? {});
    const [low, high] = [Math.min(...s), Math.max(...s)];
    const expected = [
      [2 / 12, 3.2 / 12],
      [8.8 / 12, 10 / 12],
    ];
    expect(expected.some(([a = 0, b = 0]) => Math.abs(low - a) + Math.abs(high - b) < 1e-6)).toBe(
      true,
    );
  });

  it("keeps the texture on both pieces of a split wall, each on its own stretch of the image", async () => {
    await commit(0, { creations: [building()] });
    await commit(1, lay(await store(rectified)));
    const read = readPart((await containedSurfaces(tx, Number(await currentId()))) ?? []);
    if (!read.ok) throw new Error(JSON.stringify(read.problems));
    let n = 0;
    const flat = { eavesHeight: TOP - BASE, roof: { type: "flat" } } as const;
    // Across the south wall 5 m from its west end: the west piece continues.
    const split = splitPart({
      objectid: ID,
      className: "bldg:Building",
      part: read.part,
      cut: [
        [X + 5, Y - 1],
        [X + 5, Y + 9],
      ],
      continuing: "left",
      roofs: { left: flat, right: flat },
      newObjectid: `${ID}-piece`,
      newId: () => `${ID}-s${++n}`,
    });
    if (!split.ok) throw new Error(JSON.stringify(split.problems));
    const done = await commit(2, {
      splits: [{ feature: split.continuing, pieces: [split.created], notInherited: [] }],
    });
    if (!done.ok) throw new Error(JSON.stringify(done.error));

    const stretch = async (top: string) => {
      const s = (await mapped(top)).flatMap((r) => sOf(r.mapping));
      return [Math.min(...s), Math.max(...s)];
    };
    const [west, east] = [await stretch(ID), await stretch(`${ID}-piece`)];
    expect(west[0]).toBeCloseTo(0, 9);
    expect(west[1]).toBeCloseTo(5 / 12, 9);
    expect(east[0]).toBeCloseTo(5 / 12, 9);
    expect(east[1]).toBeCloseTo(1, 9);
  });

  it("reads each textured geometry of a feature's building, with its map, for the checks", async () => {
    await commit(0, { creations: [building()] });
    await commit(1, lay(await store(rectified)));
    const { stored, tops } = await readStoredTextures(tx, [SOUTH]);
    expect(tops).toEqual(new Map([[SOUTH, ID]]));
    expect(stored.map(({ map, ...rest }) => ({ ...rest, affine: map !== undefined }))).toEqual([
      {
        top: ID,
        surface: SOUTH,
        property: "core:lod2MultiSurface",
        theme: THEME,
        affine: true,
      },
    ]);
  });

  it("takes the texture off the new version and leaves it on the one before", async () => {
    await commit(0, { creations: [building()] });
    await commit(1, lay(await store(rectified)));
    const before = await currentId();
    const off = await commit(2, lay());
    if (!off.ok) throw new Error(JSON.stringify(off.error));
    expect(await mapped()).toEqual([]);
    const { rows } = await tx.query(
      "select count(*)::int as n from citydb.appearance where feature_id = any($1::bigint[])",
      [[before, await currentId()]],
    );
    expect(rows[0]).toEqual({ n: 1 });
  });

  it("refuses a photo still to be rectified", async () => {
    await commit(0, { creations: [building()] });
    const refused = await commit(1, lay(await store(photo)));
    expect(refused).toMatchObject({
      ok: false,
      error: { code: "invalid-texture", objectid: SOUTH },
    });
  });
});
