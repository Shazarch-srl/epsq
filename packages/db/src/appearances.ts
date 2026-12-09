/**
 * Textures of current features for the 3D view (ADR-0025): each textured polygon, Earth-centred,
 * with its texture coordinates and the image they refer to, in one appearance theme
 * (3DCityDB v5 appearance module). Images are read one by one, as the view needs them.
 */
import type { Vec2, Vec3 } from "@epsq/geometry";
import { CURRENT } from "./features.ts";
import type { BBox } from "./meshes.ts";
import type { Queryable } from "./queryable.ts";

/** An appearance theme of current features; `null` names appearances without one. */
export interface Theme {
  readonly theme: string | null;
  /** How many current top-level features have an appearance of the theme. */
  readonly features: number;
}

/** A polygon to draw with a texture: its rings in EPSG:4978 and [s, t] per point. */
export interface TexturedPolygon {
  /** The `tex_image` the coordinates refer to. */
  readonly image: string;
  readonly rings: readonly (readonly Vec3[])[];
  readonly coordinates: readonly (readonly Vec2[])[];
}

/** The themes of the current features' appearances, by name. */
export async function readThemes(db: Queryable): Promise<Theme[]> {
  const { rows } = await db.query<Theme>(
    `select a.theme, count(distinct a.feature_id)::int as features
       from citydb.appearance a join citydb.feature f on f.id = a.feature_id
      where ${CURRENT}
      group by a.theme order by a.theme nulls first`,
  );
  return rows;
}

/**
 * The textured polygons of up to `limit` current top-level features whose envelope meets
 * `bbox`, in `theme`: of each feature, those of the highest level of detail it has, as the
 * view draws it (`readMeshes`).
 */
export async function readTexturedPolygons(
  db: Queryable,
  area: { readonly bbox: BBox; readonly theme: string | null; readonly limit: number },
): Promise<TexturedPolygon[]> {
  const { rows } = await db.query<{
    image: string;
    mapping: Readonly<Record<string, readonly (readonly Vec2[])[]>>;
    properties: { children?: readonly { objectId?: string; geometryIndex?: number }[] } | null;
    polygons: readonly { coordinates: Vec3[][] }[] | null;
  }>(
    `with recursive
       top as (
         select f.id from citydb.feature f
           join citydb.objectclass o on o.id = f.objectclass_id
          where ${CURRENT} and o.is_toplevel = 1
            and f.envelope && st_makeenvelope($1, $2, $3, $4, (select srid from citydb.database_srs))
            and exists (select 1 from citydb.appearance a where a.feature_id = f.id)
          order by f.id limit $5),
       tree (root, id) as (
         select id, id from top
         union all
         select t.root, p.val_feature_id from tree t join citydb.property p on p.feature_id = t.id
          where p.val_relation_type = 1 and p.val_feature_id is not null)
     select d.tex_image_id::text as image, m.texture_mapping as mapping,
            g.geometry_properties as properties,
            (select json_agg(st_asgeojson(x.geom)::json order by x.path)
               from st_dump(st_transform(g.geometry, 4978)) x
              where st_geometrytype(x.geom) = 'ST_Polygon') as polygons
       from tree t
       join citydb.feature f on f.id = t.id and ${CURRENT}
       left join lateral (
         select max(hp.val_lod) as lod from citydb.property hp
          where hp.feature_id = t.id and hp.val_geometry_id is not null) best on true
       join citydb.property gp on gp.feature_id = t.id and gp.val_geometry_id is not null
            and gp.val_lod is not distinct from best.lod
       join citydb.surface_data_mapping m on m.geometry_data_id = gp.val_geometry_id
            and m.texture_mapping is not null
       join citydb.geometry_data g on g.id = m.geometry_data_id
       join citydb.surface_data d on d.id = m.surface_data_id and d.tex_image_id is not null
       join citydb.appear_to_surface_data x on x.surface_data_id = d.id
       join citydb.appearance a on a.id = x.appearance_id and a.feature_id = t.root
            and a.theme is not distinct from $6
      order by t.root, g.id`,
    [...area.bbox, area.limit, area.theme],
  );
  return rows.flatMap((row) =>
    (row.properties?.children ?? []).flatMap((child) => {
      const polygon =
        child.geometryIndex === undefined
          ? undefined
          : row.polygons?.[child.geometryIndex]?.coordinates;
      const coordinates = child.objectId === undefined ? undefined : row.mapping[child.objectId];
      const fits =
        polygon !== undefined &&
        coordinates?.length === polygon.length &&
        polygon.every((ring, i) => coordinates[i]?.length === ring.length);
      return fits ? [{ image: row.image, rings: polygon, coordinates }] : [];
    }),
  );
}

/** A texture image's bytes and media type; undefined when the database holds only its URI. */
export async function readTextureImage(
  db: Queryable,
  id: string,
): Promise<{ readonly mediaType: string; readonly bytes: Uint8Array } | undefined> {
  const { rows } = await db.query<{ mime_type: string | null; image_data: Uint8Array | null }>(
    "select mime_type, image_data from citydb.tex_image where id = $1",
    [id],
  );
  const row = rows[0];
  if (row?.image_data === null || row === undefined) return undefined;
  // Imported textures may have no media type: the browser then reads the image's own header.
  return { mediaType: row.mime_type ?? "application/octet-stream", bytes: row.image_data };
}
