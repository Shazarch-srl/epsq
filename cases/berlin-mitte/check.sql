-- The Berlin Mitte assignment (docs/tutorial/berlin-mitte.md), step by step: done or to do.
-- Read-only. `pnpm case:check` runs it on the case database; the server's
-- case-berlin-mitte.db.test.ts runs it after doing the assignment through the API.
with building as (
  select o.id from citydb.objectclass o join citydb.namespace n on n.id = o.namespace_id
   where n.alias = 'bldg' and o.classname = 'Building'
),
committed as (
  select fc.objectid, fc.kind, s.kind as source_kind
    from groma.feature_change fc
    join groma.change_set cs on cs.id = fc.change_set_id and cs.status = 'committed'
    join groma.change_set_source css on css.change_set_id = cs.id
    join groma.source s on s.id = css.source_id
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
     exists (select 1 from citydb.feature where objectid = 'DEBE3DHRvSUoxIfN' and termination_date is not null))
  ) as steps (n, step, done)
 order by n;
