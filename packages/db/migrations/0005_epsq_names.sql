-- The ledger schema is `epsq` (the migration runner renames an older `groma` one before any migration).
-- A function body is stored as text, so the ledger's guards still named the old schema: each
-- is created again with the new name. A database made after the rename has none to change.
do $$
declare
  f record;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'epsq' and p.prosrc like '%groma.%'
  loop
    execute replace(pg_get_functiondef(f.oid), 'groma.', 'epsq.');
  end loop;
end $$;
