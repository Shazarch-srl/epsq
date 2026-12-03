-- Input for pg2b3dm (ADR-0009 spike). Lives in its own schema: the citydb schema is never
-- altered (ADR-0001). Only current versions are tiled (ADR-0003): pg2b3dm itself knows
-- nothing about termination_date, so tiling citydb.geometry_data directly would include
-- terminated features. Same rule as GET /meshes: draw a top-level feature from the surfaces
-- it contains, and from its own geometry only when it contains none.
create schema if not exists spike_tiles;
drop materialized view if exists spike_tiles.surfaces;

create materialized view spike_tiles.surfaces as
with recursive
tree (root, id) as (
  select f.id, f.id
    from citydb.feature f
    join citydb.objectclass o on o.id = f.objectclass_id
   where o.is_toplevel = 1 and f.termination_date is null
  union all
  select t.root, p.val_feature_id
    from tree t
    join citydb.property p on p.feature_id = t.id
   where p.val_relation_type = 1 and p.val_feature_id is not null),
geoms as (
  select t.root, t.id, t.id = t.root as own, g.id as geometry_id, g.geometry
    from tree t
    join citydb.feature f on f.id = t.id and f.termination_date is null
    join citydb.geometry_data g on g.feature_id = t.id)
select g.geometry_id as id,
       r.objectid,
       n.alias || ':' || o.classname as classname,
       g.geometry as geom,
       json_build_object('PbrMetallicRoughness', json_build_object('BaseColors', json_build_array(
         case when o.classname = 'RoofSurface' then '#9E3829'
              when o.classname = 'GroundSurface' then '#4D4D4D'
              else '#D9D4C7' end)))::text as shader
  from geoms g
  join citydb.feature r on r.id = g.root
  join citydb.feature f on f.id = g.id
  join citydb.objectclass o on o.id = f.objectclass_id
  join citydb.namespace n on n.id = o.namespace_id
 where not (g.own and exists (select 1 from geoms c where c.root = g.root and not c.own));

create index on spike_tiles.surfaces using gist (st_centroid(st_envelope(geom)));
