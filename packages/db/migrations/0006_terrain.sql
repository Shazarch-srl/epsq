-- Terrain kept as reference layers beside the model (ADR-0021): a DTM grid as its file gives
-- it, with the source it comes from and the person who added it. Never in `citydb`. A layer
-- is retired, with who and when, never changed otherwise nor deleted.
begin;
create table epsq.terrain (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (btrim(name) <> ''),
  source_id      uuid not null references epsq.source (id),
  srid           integer not null,
  vertical_srid  integer,  -- null: stated unknown by the person who added it
  west           double precision not null,
  north          double precision not null,
  cell_width     double precision not null check (cell_width > 0),
  cell_height    double precision not null check (cell_height > 0),
  column_count   integer not null check (column_count >= 2),
  row_count      integer not null check (row_count >= 2),
  -- 32-bit floats, little-endian, row by row from the north-west cell; NaN where none.
  heights        bytea not null,
  min_height     double precision not null,
  max_height     double precision not null,
  added_by       uuid not null references epsq.agent (id),
  added_at       timestamptz not null default now(),
  retired_by     uuid references epsq.agent (id),
  retired_at     timestamptz,
  constraint terrain_heights_fill_grid check (length(heights) = 4 * column_count * row_count),
  constraint terrain_retired_fields check ((retired_by is null) = (retired_at is null))
);

create function epsq.guard_terrain() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'epsq.terrain layers are retired, not deleted';
  end if;
  if tg_op = 'INSERT' then
    if (select kind from epsq.agent where id = new.added_by) <> 'person' then
      raise exception 'a terrain layer is added by a person';
    end if;
    return new;
  end if;
  if old.retired_at is not null
     or (to_jsonb(new) - 'retired_by' - 'retired_at') <> (to_jsonb(old) - 'retired_by' - 'retired_at') then
    raise exception 'a terrain layer can only be retired, once';
  end if;
  return new;
end $$;
create trigger terrain_guard before insert or update or delete on epsq.terrain
  for each row execute function epsq.guard_terrain();
commit;
