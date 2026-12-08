-- Map layers and facade images kept as references beside the model (ADR-0022): imagery linked
-- from a service, vector features copied from a file, and images laid on a facade. Never in
-- `citydb`. Each is added by a person with its source, retired rather than deleted; only
-- display settings (and a facade image's matched points) change otherwise.
-- Needs PostGIS (a map feature's geometry), as 3DCityDB does: PGlite tests skip this file.
begin;
create table epsq.map_layer (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('wms', 'wmts', 'xyz', 'vector')),
  name        text not null check (btrim(name) <> ''),
  source_id   uuid not null references epsq.source (id),
  -- A service's address and parameters (layer, format, tile matrix set, CRS); null for files.
  service     jsonb,
  -- A vector layer's CRS, as its file gives it or the person states.
  srid        integer,
  -- Display settings: draped on the terrain, or at `height` (m) where none lies under it.
  draped      boolean not null default true,
  height      double precision not null default 0,
  opacity     real not null default 1 check (opacity > 0 and opacity <= 1),
  position    integer not null default 0,
  added_by    uuid not null references epsq.agent (id),
  added_at    timestamptz not null default now(),
  retired_by  uuid references epsq.agent (id),
  retired_at  timestamptz,
  constraint map_layer_service_or_file check ((kind = 'vector') = (service is null)),
  constraint map_layer_vector_srid check ((kind = 'vector') = (srid is not null)),
  constraint map_layer_retired_fields check ((retired_by is null) = (retired_at is null))
);

create table epsq.map_feature (
  layer_id    uuid not null references epsq.map_layer (id),
  index       integer not null check (index >= 0),
  geometry    geometry not null,
  properties  jsonb not null default '{}',
  primary key (layer_id, index)
);
create index map_feature_geometry on epsq.map_feature using gist (geometry);

create table epsq.facade_image (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (btrim(name) <> ''),
  source_id         uuid not null references epsq.source (id),
  -- The boundary surface it lies on.
  surface_objectid  text not null,
  media_type        text not null check (media_type in ('image/jpeg', 'image/png', 'image/webp')),
  image             bytea not null,
  width             integer not null check (width > 0),
  height            integer not null check (height > 0),
  -- [{ "image": [column, row], "at": [x, y, z] }, …] in pixels and the database CRS.
  points            jsonb not null check (jsonb_array_length(points) >= 2),
  added_by          uuid not null references epsq.agent (id),
  added_at          timestamptz not null default now(),
  retired_by        uuid references epsq.agent (id),
  retired_at        timestamptz,
  constraint facade_image_retired_fields check ((retired_by is null) = (retired_at is null))
);

/** A reference is added by a person and retired once; only `changeable` columns change. */
create function epsq.guard_reference() returns trigger language plpgsql as $$
declare
  changeable text[] := tg_argv;
begin
  if tg_op = 'DELETE' then
    raise exception '% rows are retired, not deleted', tg_table_name;
  end if;
  if tg_op = 'INSERT' then
    if (select kind from epsq.agent where id = new.added_by) <> 'person' then
      raise exception 'a % row is added by a person', tg_table_name;
    end if;
    return new;
  end if;
  if old.retired_at is not null then
    raise exception 'a retired % row does not change', tg_table_name;
  end if;
  if (to_jsonb(new) - changeable - 'retired_by' - 'retired_at')
     <> (to_jsonb(old) - changeable - 'retired_by' - 'retired_at') then
    raise exception 'only % of a % row change', array_to_string(changeable, ', '), tg_table_name;
  end if;
  return new;
end $$;
create trigger map_layer_guard before insert or update or delete on epsq.map_layer
  for each row execute function epsq.guard_reference('draped', 'height', 'opacity', 'position');
create trigger facade_image_guard before insert or update or delete on epsq.facade_image
  for each row execute function epsq.guard_reference('points');

-- A layer's features come with it and never change.
create function epsq.guard_map_feature() returns trigger language plpgsql as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'epsq.map_feature rows never change';
  end if;
  if (select retired_at from epsq.map_layer where id = new.layer_id) is not null then
    raise exception 'a retired layer takes no features';
  end if;
  return new;
end $$;
create trigger map_feature_guard before insert or update or delete on epsq.map_feature
  for each row execute function epsq.guard_map_feature();
commit;
