-- The Berlin Mitte assignment (docs/tutorial/berlin-mitte.md), step by step: done or to do.
-- Read-only. `pnpm case:check` runs it on the case database; the server's
-- case-berlin-mitte.db.test.ts runs it after doing the assignment through the API.
with building as (
  select o.id from citydb.objectclass o join citydb.namespace n on n.id = o.namespace_id
   where n.alias = 'bldg' and o.classname = 'Building'
),
committed as (
  select fc.objectid, fc.kind, s.kind as source_kind
    from epsq.feature_change fc
    join epsq.change_set cs on cs.id = fc.change_set_id and cs.status = 'committed'
    join epsq.change_set_source css on css.change_set_id = cs.id
    join epsq.source s on s.id = css.source_id
),
-- The annex: a building created by a committed change set, in the second courtyard.
annex as (
  select f.id, f.objectid from citydb.feature f
   where f.termination_date is null
     and f.objectclass_id in (select id from building)
     and f.objectid in (select objectid from committed where kind = 'create')
     and st_dwithin(st_centroid(st_force2d(f.envelope)),
                    st_setsrid(st_makepoint(392409.37, 5819870.44), st_srid(f.envelope)), 3)
),
-- The annex's footprint, the outline of its ground surface, edge by edge: length and azimuth.
annex_edge as (
  select st_length(e) as len, degrees(st_azimuth(st_startpoint(e), st_endpoint(e))) as az
    from (select st_makeline(st_pointn(r, n), st_pointn(r, n + 1)) as e
            from (select st_exteriorring((st_dump(st_force2d(g.geometry))).geom) as r
                    from annex a
                    join citydb.property p on p.feature_id = a.id and p.val_relation_type = 1
                    join citydb.feature c on c.id = p.val_feature_id
                    join citydb.objectclass o on o.id = c.objectclass_id and o.classname = 'GroundSurface'
                    join citydb.geometry_data g on g.feature_id = c.id) ring,
                 generate_series(1, st_npoints(r) - 1) n) edges
),
-- How each feature's last committed operation made it, by the tool its generator names.
made as (
  select distinct on (op.params -> 'feature' ->> 'objectid')
         op.params -> 'feature' ->> 'objectid' as objectid, op.change_set_id, op.name,
         op.params -> 'generator' ->> 'tool' as tool
    from epsq.operation op
    join epsq.change_set cs on cs.id = op.change_set_id and cs.status = 'committed'
   where op.params ? 'feature'
   order by op.params -> 'feature' ->> 'objectid', cs.committed_at desc, op.seq desc
),
-- The current values the steps read: the court's, its part's and the annex's.
value as (
  select f.objectid, p.name, coalesce(p.val_string, p.val_int::text) as v
    from citydb.feature f join citydb.property p on p.feature_id = f.id and p.parent_id is null
   where f.termination_date is null
     and (f.objectid in ('DEBE3DHRvSUoxIfN', 'DEBE01YYK000019h') or f.id in (select id from annex))
)
select n as "#", step as "Step", case when done then 'done' else 'to do' end as "Status"
  from (values
    (1, 'The Berlin tile is loaded: 763 buildings',
     (select count(*) from citydb.feature
       where termination_date is null and objectid like 'DEBE%'
         and objectclass_id in (select id from building)) = 763),
    (2, 'Roof type of building part DEBE3DHRvSUoxIfN is 3100, committed from the survey',
     exists (select 1 from value where objectid = 'DEBE3DHRvSUoxIfN' and name = 'roofType' and v = '3100')
     and exists (select 1 from committed
                  where objectid in ('DEBE3DHRvSUoxIfN', 'DEBE01YYK000019h') and source_kind = 'survey')),
    (3, 'Building DEBE01YYK000019h has 5 storeys above ground, committed from the survey',
     exists (select 1 from value where objectid = 'DEBE01YYK000019h' and name = 'storeysAboveGround' and v = '5')
     and exists (select 1 from committed where objectid = 'DEBE01YYK000019h' and source_kind = 'survey')),
    (4, 'The courtyard annex is in the model, committed',
     exists (select 1 from annex)),
    (5, 'The annex has function 31001_3015 and roof type 1000',
     exists (select 1 from annex a
              where exists (select 1 from value where objectid = a.objectid and name = 'function' and v = '31001_3015')
                and exists (select 1 from value where objectid = a.objectid and name = 'roofType' and v = '1000'))),
    (6, 'The versions before the survey are kept, terminated',
     exists (select 1 from citydb.feature where objectid = 'DEBE3DHRvSUoxIfN' and termination_date is not null)),
    -- Drawn with the building tool: 12.0 × 6.0 m (tape, 0.05 m), square corners, its long side
    -- along the courtyard's south facade (azimuth 64.9°, ring 5 of DEBE01YYK000017e's ground).
    (7, 'The annex is drawn as a 12.0 by 6.0 m rectangle along the courtyard facade',
     exists (select 1 from annex a join made m on m.objectid = a.objectid
              where m.tool = 'epsq-web building tool')
     and (select count(*) from annex_edge) = 4
     and (select count(*) from annex_edge where abs(len - 12.0) <= 0.05) = 2
     and (select count(*) from annex_edge where abs(len - 6.0) <= 0.05) = 2
     and (select bool_and(abs(mod((az - 64.9 + 405)::numeric, 90) - 45) <= 0.5) from annex_edge)),
    -- The roof tool's reshape (ADR-0017) keeps the part's objectid: a new version, a gable.
    (8, 'The roof of building part DEBE3DHRvSUoxIfN is a gable, keeping its identifier',
     exists (select 1 from made m
               join epsq.feature_change fc
                 on fc.change_set_id = m.change_set_id and fc.objectid = m.objectid and fc.kind = 'modify'
              where m.objectid = 'DEBE3DHRvSUoxIfN' and m.name = 'reshape-feature')
     and (select count(*) from citydb.feature b
            join citydb.property p on p.feature_id = b.id and p.val_relation_type = 1
            join citydb.feature c on c.id = p.val_feature_id
            join citydb.objectclass o on o.id = c.objectclass_id and o.classname = 'RoofSurface'
           where b.objectid = 'DEBE3DHRvSUoxIfN' and b.termination_date is null) = 2),
    -- The colleague's draft (draft.json) proposes 4 storeys from an older register: the
    -- trainee compares it with the committed 5 and discards it.
    (9, 'The colleague''s draft on the court''s storeys is discarded: the survey decided',
     exists (select 1 from epsq.change_set cs join epsq.operation op on op.change_set_id = cs.id
              where cs.status = 'rejected' and op.name = 'set-property'
                and op.params -> 'objectids' ? 'DEBE01YYK000019h'
                and op.params ->> 'property' = 'bldg:storeysAboveGround')
     and exists (select 1 from value where objectid = 'DEBE01YYK000019h' and name = 'storeysAboveGround' and v = '5')),
    -- The ground under the model (ADR-0021): a terrain layer from the case's DGM1 cut, its
    -- source the file itself (dgm1/README.md gives the checksum), heights in DHHN2016.
    (10, 'Berlin''s DGM1 is under the model as a terrain layer, heights in DHHN2016',
     exists (select 1 from epsq.terrain t join epsq.source s on s.id = t.source_id
              where t.retired_at is null and t.vertical_srid = 7837
                and s.checksum = 'sha256:d97d4d26ee21b41fe9071ea11505f0cbcbbc43ff51c8dc9011f06e4bcf3dc875')),
    -- The annex on that ground (roadmap R6): the change set that drew it cites the terrain's
    -- file, as the editor does when the ground height it reads from it is kept, and the
    -- validation, run against the terrain, did not find it above or below the ground.
    (11, 'The annex stands on the DGM1: its ground height read from it and checked',
     exists (select 1 from annex a
               join epsq.feature_change fc on fc.objectid = a.objectid and fc.kind = 'create'
               join epsq.change_set_source css on css.change_set_id = fc.change_set_id
               join epsq.terrain t on t.source_id = css.source_id
              where t.retired_at is null and t.vertical_srid = 7837)
     and not exists (select 1 from annex a join epsq.finding fi on fi.objectid = a.objectid
                      where fi.rule_id = 'geometry.ground-offset'))
  ) as steps (n, step, done)
 order by n;
