-- What a 3DCityDB holds, one line per fact, for comparing a database with one read back from
-- its export (exchange.sh, ADR-0023). Each line starts with the top-level feature version it
-- belongs to: its identity, creation and termination. Identity is the objectid, or the
-- gml:identifier the Versioning export gives a past version whose gml:id it renamed.
-- A geometry is its polygons, in any order. A texture is its image and the coordinates of the
-- polygons it maps, to 1e-4, per version and theme, in any order (ADR-0025): a polygon counts
-- once, though citydb-tool's import maps it in every geometry that holds it (the wall's surface
-- and the building's solid) where EPSq maps it in the surface's. Ids, row order,
-- children's lifespans and the columns citydb-tool fills on import (last_modification_date,
-- updating_person, reason_for_update, lineage) are left out: they are the database's, not the
-- model's.
\pset format unaligned
\pset tuples_only on
\pset footer off
with recursive
  identity as (
    select f.id, f.objectclass_id,
           case when f.identifier_codespace = 'urn:epsq:objectid' then f.identifier
                else f.objectid end as name
      from citydb.feature f
  ),
  tree as (
    select f.id as root, f.id
      from citydb.feature f join citydb.objectclass o on o.id = f.objectclass_id
     where o.is_toplevel = 1
    union all
    select t.root, p.val_feature_id
      from tree t join citydb.property p on p.feature_id = t.id
     where p.val_feature_id is not null and p.val_relation_type = 1
  ),
  path as (
    select p.id, p.feature_id, n.alias || ':' || p.name as path
      from citydb.property p left join citydb.namespace n on n.id = p.namespace_id
     where p.parent_id is null
    union all
    select c.id, c.feature_id, path.path || '/' || n.alias || ':' || c.name
      from path join citydb.property c on c.parent_id = path.id
      left join citydb.namespace n on n.id = c.namespace_id
  ),
  root as (
    select f.id, concat_ws(' ', i.name, f.creation_date, f.termination_date) as version
      from citydb.feature f join identity i on i.id = f.id
     where f.id in (select root from tree)
  ),
  fact as (
    select t.root, i.name || ' is ' || o.classname as line
      from tree t join identity i on i.id = t.id join citydb.objectclass o on o.id = i.objectclass_id
    union all
    select t.root, i.name || ' ' || path.path || ' = ' || concat_ws(' ',
             p.val_string, p.val_int, round(p.val_double::numeric, 6), p.val_timestamp,
             p.val_uri, p.val_codespace, p.val_uom, p.val_array, p.val_lod, p.val_content,
             p.val_content_mime_type,
             'geometry ' || (select md5(string_agg(polygon, ',' order by polygon))
                               from (select st_astext(d.geom, 4) as polygon
                                       from st_dump(g.geometry) d) polygons),
             'implicit ' || st_astext(p.val_implicitgeom_refpoint, 4),
             'feature ' || target.name || ' ' || p.val_relation_type,
             case when p.val_appearance_id is not null then 'appearance' end,
             case when p.val_address_id is not null then 'address' end)
      from tree t
      join identity i on i.id = t.id
      join citydb.property p on p.feature_id = t.id
      join path on path.id = p.id
      left join citydb.geometry_data g on g.id = p.val_geometry_id
      left join identity target on target.id = p.val_feature_id
    union all
    select root, name || ' texture ' || coalesce(theme, '(no theme)') || ' = image ' || image ||
             ' polygons ' || md5(string_agg(distinct polygon, ';' order by polygon))
      from (select a.feature_id as root, r.name, a.theme,
                   md5(ti.image_data) || ' ' || ti.mime_type as image,
                   (select string_agg(round(c::text::numeric, 4)::text, ' ' order by n)
                      from jsonb_path_query(k.rings, '$[*][*][*]') with ordinality q(c, n))
                     as polygon
              from citydb.appearance a
              join identity r on r.id = a.feature_id
              join citydb.appear_to_surface_data ats on ats.appearance_id = a.id
              join citydb.surface_data sd on sd.id = ats.surface_data_id
              join citydb.tex_image ti on ti.id = sd.tex_image_id
              join citydb.surface_data_mapping m on m.surface_data_id = sd.id
              join citydb.geometry_data g on g.id = m.geometry_data_id
              join tree t on t.root = a.feature_id and t.id = g.feature_id
              cross join lateral jsonb_each(m.texture_mapping) k(polygon, rings)) textured
     group by root, name, theme, image
  )
select root.version || ' | ' || fact.line
  from fact join root on root.id = fact.root
 order by 1;
