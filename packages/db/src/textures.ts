/**
 * Textures in the model (ADR-0025): a rectified facade image laid on a boundary surface as a
 * CityGML `app:ParameterizedTexture` mapped by texture coordinates (OGC 20-010, Appearance),
 * stored as 3DCityDB v5 does (appearance module: `appearance`, `surface_data`, `tex_image`,
 * `surface_data_mapping` keyed by polygon objectid, one [s, t] per ring coordinate), in a
 * local appearance of the top-level feature per theme. Runs inside the commit, on the new
 * versions only: textures whose coordinates are affine in their plane follow the rings the
 * commit changes.
 */
import type { StoredTexture, TextureSurfaceParams } from "@epsq/core";
import {
  fitTextureMap,
  overlapsImage,
  type TexturedPoint,
  type TextureMap,
  texturePolygon,
  type Vec2,
  type Vec3,
} from "@epsq/geometry";
import type { Ids } from "./ids.ts";
import type { Queryable } from "./queryable.ts";

/** The Appearance module's names, as 3DCityDB's metadata holds them. */
const TEXTURE_CLASS = "app:ParameterizedTexture";
const APPEARANCE_TYPE = "core:AppearanceProperty";
const APPEARANCE_PROPERTY = { namespace: "core", name: "appearance" } as const;
const EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** A texture of a feature's version before the commit, affine in its plane. */
export interface KeptTexture {
  /** The FEATURE id of the top-level feature's version before the commit. */
  readonly root: string;
  readonly surfaceData: string;
  readonly theme: string | null;
  readonly map: TextureMap;
}

/** A texture to lay or take off, on the new version of its surface. */
export interface TextureTarget {
  readonly texture: TextureSurfaceParams;
  /** The FEATURE id of the surface's new version. */
  readonly surface: string;
}

export type TextureError = {
  readonly code: "invalid-texture";
  readonly objectid: string;
  readonly message: string;
};

/** 3DCityDB's `texture_mapping`: per polygon objectid, per ring, [s, t] per coordinate. */
type TextureMapping = Readonly<Record<string, readonly (readonly Vec2[])[]>>;

interface SurfaceRow {
  readonly id: string;
  readonly properties: {
    readonly children?: readonly { objectId?: string; geometryIndex?: number }[];
  } | null;
  readonly polygons: readonly { readonly coordinates: Vec3[][] }[] | null;
}

/** Each polygon of a geometry row with an objectid, by objectid. */
function polygonsOf(row: SurfaceRow): [string, Vec3[][]][] {
  return (row.properties?.children ?? []).flatMap((c) => {
    const polygon =
      c.geometryIndex === undefined ? undefined : row.polygons?.[c.geometryIndex]?.coordinates;
    return c.objectId === undefined || polygon === undefined ? [] : [[c.objectId, polygon]];
  });
}

const POLYGONS = `g.geometry_properties as properties,
  (select json_agg(st_asgeojson(d.geom)::json order by d.path)
     from st_dump(g.geometry) d where st_geometrytype(d.geom) = 'ST_Polygon') as polygons`;

/** Features below each of `$1`, themselves included, with the one they are below. */
const TREE = `tree (top, id) as (
  select t, t from unnest($1::bigint[]) t
  union
  select tree.top, p.val_feature_id from tree
    join citydb.property p on p.feature_id = tree.id and p.val_relation_type = 1
    join citydb.feature c on c.id = p.val_feature_id and c.termination_date is null)`;

/** A textured surface geometry below a top-level feature, its mapping and its polygons. */
type TexturedRow = SurfaceRow & {
  readonly top: string;
  readonly top_objectid: string;
  readonly surface: string;
  readonly property: string;
  readonly surface_data: string;
  readonly theme: string | null;
  readonly mapping: TextureMapping;
};

/** The textured surface geometries of the top-level features `tops`, by FEATURE id. */
async function texturedRows(db: Queryable, tops: readonly string[]): Promise<TexturedRow[]> {
  const { rows } = await db.query<TexturedRow>(
    `with recursive ${TREE}
     select tree.top::text, t.objectid as top_objectid, s.objectid as surface,
            n.alias || ':' || gp.name as property, m.surface_data_id::text as surface_data,
            a.theme, m.texture_mapping as mapping, g.id::text, ${POLYGONS}
       from tree
       join citydb.feature t on t.id = tree.top
       join citydb.feature s on s.id = tree.id
       join citydb.geometry_data g on g.feature_id = tree.id
       join citydb.property gp on gp.val_geometry_id = g.id
       join citydb.namespace n on n.id = gp.namespace_id
       join citydb.surface_data_mapping m on m.geometry_data_id = g.id
       join citydb.appear_to_surface_data x on x.surface_data_id = m.surface_data_id
       join citydb.appearance a on a.id = x.appearance_id and a.feature_id = tree.top
      where m.texture_mapping is not null and st_geometrytype(g.geometry) = 'ST_MultiPolygon'`,
    [tops],
  );
  return rows;
}

/**
 * The affine map of each texture, by top-level feature and surface data, fitted on all the
 * rings it maps; undefined for one whose coordinates follow no plane.
 */
function fittedMaps(rows: readonly TexturedRow[]): Map<string, TextureMap | undefined> {
  const points = new Map<string, TexturedPoint[]>();
  for (const row of rows) {
    const fit = points.get(fitKey(row)) ?? [];
    for (const [objectid, rings] of polygonsOf(row)) {
      const coordinates = row.mapping[objectid];
      rings.forEach((ring, r) => {
        const st = coordinates?.[r];
        // A ring whose coordinates do not match its points is left out of the fit.
        if (st?.length === ring.length) {
          for (const [i, at] of ring.entries()) fit.push({ at, st: st[i] as Vec2 });
        }
      });
    }
    points.set(fitKey(row), fit);
  }
  return new Map([...points].map(([key, fit]) => [key, fitTextureMap(fit)]));
}

const fitKey = (row: TexturedRow) => `${row.top} ${row.surface_data}`;

/**
 * The textures of the top-level features `roots` (their versions before the commit) whose
 * coordinates are affine in their plane: those a changed ring can keep.
 */
export async function readKeptTextures(
  tx: Queryable,
  roots: readonly string[],
): Promise<KeptTexture[]> {
  const rows = await texturedRows(tx, roots);
  const maps = fittedMaps(rows);
  const kept = new Map<string, KeptTexture>();
  for (const row of rows) {
    const map = maps.get(fitKey(row));
    if (map !== undefined) {
      kept.set(fitKey(row), {
        root: row.top,
        surfaceData: row.surface_data,
        theme: row.theme,
        map,
      });
    }
  }
  return [...kept.values()];
}

/**
 * The textures on the current versions of the features `objectids` and of everything in the
 * same top-level features, with the top-level feature of each of `objectids`: what the checks
 * before commit need to tell whether a new shape keeps them (ADR-0025, decision 6).
 */
export async function readStoredTextures(
  db: Queryable,
  objectids: readonly string[],
): Promise<{ readonly stored: StoredTexture[]; readonly tops: Map<string, string> }> {
  const { rows: found } = await db.query<{ objectid: string; top: string; top_objectid: string }>(
    `with recursive up (objectid, id, depth) as (
       select objectid, id, 0 from citydb.feature
        where objectid = any($1) and termination_date is null
       union
       select up.objectid, p.feature_id, up.depth + 1 from up
         join citydb.property p on p.val_feature_id = up.id and p.val_relation_type = 1)
     select distinct on (up.objectid) up.objectid, up.id::text as top, f.objectid as top_objectid
       from up join citydb.feature f on f.id = up.id
      order by up.objectid, up.depth desc`,
    [objectids],
  );
  const rows = await texturedRows(db, [...new Set(found.map((f) => f.top))]);
  const maps = fittedMaps(rows);
  const stored = rows.map((row): StoredTexture => {
    const map = maps.get(fitKey(row));
    const texture = {
      top: row.top_objectid,
      surface: row.surface,
      property: row.property,
      theme: row.theme,
    };
    return map === undefined ? texture : { ...texture, map };
  });
  return { stored, tops: new Map(found.map((f) => [f.objectid, f.top_objectid])) };
}

/**
 * Give the geometries the commit wrote anew (not copied from the version before) the textures
 * their top-level feature had: each polygon in a texture's plane, facing its front and
 * reaching into the image, gets coordinates from the texture's affine map, one texture per
 * theme. `tops` gives, for each root before the commit, its top-level features after it.
 */
export async function keepTextures(
  tx: Queryable,
  ids: Ids,
  args: {
    readonly kept: readonly KeptTexture[];
    readonly tops: ReadonlyMap<string, readonly string[]>;
  },
): Promise<void> {
  for (const [root, tops] of args.tops) {
    const textures = args.kept.filter((k) => k.root === root);
    if (textures.length === 0) continue;
    const { rows } = await tx.query<SurfaceRow & { top: string }>(
      `with recursive ${TREE}
       select tree.top::text, g.id::text, ${POLYGONS}
         from tree join citydb.geometry_data g on g.feature_id = tree.id
        where st_geometrytype(g.geometry) = 'ST_MultiPolygon'
          and not exists (select 1 from pg_temp.gmap m where m.new_id = g.id)
        order by g.id`,
      [tops],
    );
    for (const row of rows) {
      const mappings = new Map<KeptTexture, Record<string, Vec2[][]>>();
      for (const [objectid, rings] of polygonsOf(row)) {
        const themes = new Set<string | null>();
        for (const texture of textures) {
          if (themes.has(texture.theme)) continue;
          const coordinates = texturePolygon(texture.map, rings);
          if (coordinates === undefined || !overlapsImage(coordinates)) continue;
          themes.add(texture.theme);
          mappings.set(texture, { ...mappings.get(texture), [objectid]: coordinates });
        }
      }
      for (const [texture, mapping] of mappings) {
        await insertMapping(tx, texture.surfaceData, row.id, mapping);
        await linkAppearance(tx, ids, {
          top: row.top,
          theme: texture.theme,
          surfaceData: texture.surfaceData,
        });
      }
    }
  }
}

/**
 * Lay each texture on its surface's new version, or take the theme's texture off it: every
 * polygon of the surface and of the features it contains (its openings) in the image's plane,
 * facing its front and reaching into it. An error when the image is not there, not rectified,
 * or lies on none of them; otherwise the top-level features whose appearances changed.
 */
export async function layTextures(
  tx: Queryable,
  ids: Ids,
  targets: readonly TextureTarget[],
): Promise<
  | { readonly ok: true; readonly tops: readonly string[] }
  | { readonly ok: false; readonly error: TextureError }
> {
  const tops: string[] = [];
  for (const { texture, surface } of targets) {
    const top = await topOf(tx, surface);
    tops.push(top);
    const fail = (message: string) =>
      ({
        ok: false,
        error: { code: "invalid-texture", objectid: texture.objectid, message },
      }) as const;
    await tx.query(
      `with recursive ${TREE}
       delete from citydb.surface_data_mapping m
        using citydb.geometry_data g, tree
        where g.id = m.geometry_data_id and g.feature_id = tree.id
          and m.surface_data_id in (
            select x.surface_data_id from citydb.appearance a
              join citydb.appear_to_surface_data x on x.appearance_id = a.id
             where a.feature_id = $2 and a.theme = $3)`,
      [[surface], top, texture.theme],
    );
    if (texture.image === undefined) continue;
    const image = await facadeImage(tx, texture.image);
    if (image === undefined) return fail("The facade image is retired or was never stored.");
    const map = fitTextureMap(
      image.points.map((p) => ({
        at: p.at,
        st: [p.image[0] / image.width, 1 - p.image[1] / image.height] as Vec2,
      })),
    );
    if (map === undefined) {
      return fail(
        "The facade image is a photo laid by matched points: rectify it to the surface first.",
      );
    }
    const { rows } = await tx.query<SurfaceRow>(
      `with recursive ${TREE}
       select g.id::text, ${POLYGONS}
         from tree join citydb.geometry_data g on g.feature_id = tree.id
        where st_geometrytype(g.geometry) = 'ST_MultiPolygon'
        order by g.id`,
      [[surface]],
    );
    const mapped = rows.flatMap((row) => {
      const mapping = Object.fromEntries(
        polygonsOf(row).flatMap(([objectid, rings]) => {
          const coordinates = texturePolygon(map, rings);
          return coordinates !== undefined && overlapsImage(coordinates)
            ? [[objectid, coordinates] as const]
            : [];
        }),
      );
      return Object.keys(mapping).length === 0 ? [] : [{ geometry: row.id, mapping }];
    });
    if (mapped.length === 0) {
      return fail("None of the surface's polygons lies in the image's plane, facing its front.");
    }
    const surfaceData = await insertTexture(tx, ids, image);
    for (const { geometry, mapping } of mapped) {
      await insertMapping(tx, surfaceData, geometry, mapping);
    }
    await linkAppearance(tx, ids, { top, theme: texture.theme, surfaceData });
  }
  return { ok: true, tops };
}

/** The top-level feature a new version belongs to: copies contain only copies. */
async function topOf(tx: Queryable, featureId: string): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `with recursive up (id, depth) as (
       select $1::bigint, 0
       union
       select p.feature_id, up.depth + 1 from up
         join citydb.property p on p.val_feature_id = up.id and p.val_relation_type = 1)
     select id::text from up order by depth desc limit 1`,
    [featureId],
  );
  const top = rows[0]?.id;
  if (top === undefined) throw new Error(`Feature ${featureId} is not stored`);
  return top;
}

/**
 * Drop what no longer textures anything from the new versions `tops`: a surface data their
 * geometry no longer maps leaves their appearance, and an appearance left empty goes, with the
 * property that held it. Surface data stay: earlier versions use them.
 */
export async function pruneAppearances(tx: Queryable, tops: readonly string[]): Promise<void> {
  if (tops.length === 0) return;
  await tx.query(
    `with recursive ${TREE}
     delete from citydb.appear_to_surface_data x
      using citydb.appearance a
      where a.id = x.appearance_id and a.feature_id = any($1::bigint[])
        and not exists (
          select 1 from citydb.surface_data_mapping m
            join citydb.geometry_data g on g.id = m.geometry_data_id
            join tree on tree.id = g.feature_id and tree.top = a.feature_id
           where m.surface_data_id = x.surface_data_id)`,
    [tops],
  );
  const { rows } = await tx.query<{ id: string }>(
    `select a.id::text from citydb.appearance a
      where a.feature_id = any($1::bigint[])
        and not exists (select 1 from citydb.appear_to_surface_data x where x.appearance_id = a.id)`,
    [tops],
  );
  const empty = rows.map((r) => r.id);
  if (empty.length === 0) return;
  await tx.query("delete from citydb.property where val_appearance_id = any($1::bigint[])", [
    empty,
  ]);
  await tx.query("delete from citydb.appearance where id = any($1::bigint[])", [empty]);
}

interface StoredImage {
  readonly id: string;
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly points: readonly { readonly image: Vec2; readonly at: Vec3 }[];
}

/** A facade image not retired, its points in the database CRS. */
async function facadeImage(tx: Queryable, id: string): Promise<StoredImage | undefined> {
  const { rows } = await tx.query<{
    name: string;
    media_type: string;
    image: Uint8Array;
    width: number;
    height: number;
    points: StoredImage["points"];
  }>(
    `select name, media_type, image, width, height, points
       from epsq.facade_image where id = $1 and retired_at is null`,
    [id],
  );
  const row = rows[0];
  return row === undefined
    ? undefined
    : {
        id,
        name: row.name,
        mediaType: row.media_type,
        bytes: row.image,
        width: row.width,
        height: row.height,
        points: row.points,
      };
}

/** The image as a texture: its bytes in the database, its name as the URI exports use. */
async function insertTexture(tx: Queryable, ids: Ids, image: StoredImage): Promise<string> {
  const file = `${image.name.replace(/[^\w.-]+/g, "-")}-${image.id.slice(0, 8)}.${
    EXTENSIONS[image.mediaType] ?? "img"
  }`;
  const { rows } = await tx.query<{ id: string }>(
    `with i as (
       insert into citydb.tex_image (image_uri, image_data, mime_type)
       values ($1, $2, $3) returning id)
     insert into citydb.surface_data (objectid, objectclass_id, tex_image_id)
     select 'EPSQ_' || gen_random_uuid(), $4, i.id from i
     returning id::text`,
    [file, image.bytes, image.mediaType, required(ids.classes, TEXTURE_CLASS)],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("the texture just stored cannot be read");
  return id;
}

async function insertMapping(
  tx: Queryable,
  surfaceData: string,
  geometry: string,
  mapping: Readonly<Record<string, Vec2[][]>>,
) {
  await tx.query(
    `insert into citydb.surface_data_mapping (surface_data_id, geometry_data_id, texture_mapping)
     values ($1, $2, $3)`,
    [surfaceData, geometry, JSON.stringify(mapping)],
  );
}

/** Put a surface data in the top-level feature's appearance of the theme, made if missing. */
async function linkAppearance(
  tx: Queryable,
  ids: Ids,
  args: { readonly top: string; readonly theme: string | null; readonly surfaceData: string },
) {
  const { top, theme, surfaceData } = args;
  const { rows: found } = await tx.query<{ id: string }>(
    `select id::text from citydb.appearance
      where feature_id = $1 and theme is not distinct from $2 order by id limit 1`,
    [top, theme],
  );
  let appearance = found[0]?.id;
  if (appearance === undefined) {
    const { rows } = await tx.query<{ id: string }>(
      `insert into citydb.appearance (objectid, theme, is_global, feature_id)
       values ('EPSQ_' || gen_random_uuid(), $1, 0, $2) returning id::text`,
      [theme, top],
    );
    appearance = rows[0]?.id;
    if (appearance === undefined) throw new Error("the appearance just stored cannot be read");
    await tx.query(
      `insert into citydb.property (feature_id, datatype_id, namespace_id, name, val_appearance_id)
       values ($1, $2, $3, $4, $5)`,
      [
        top,
        required(ids.datatypes, APPEARANCE_TYPE),
        required(ids.namespaces, APPEARANCE_PROPERTY.namespace),
        APPEARANCE_PROPERTY.name,
        appearance,
      ],
    );
  }
  await tx.query(
    `insert into citydb.appear_to_surface_data (appearance_id, surface_data_id)
     select $1, $2 where not exists (
       select 1 from citydb.appear_to_surface_data
        where appearance_id = $1 and surface_data_id = $2)`,
    [appearance, surfaceData],
  );
}

function required(map: ReadonlyMap<string, number>, key: string): number {
  const id = map.get(key);
  if (id === undefined) throw new Error(`3DCityDB's metadata has no ${key}`);
  return id;
}
