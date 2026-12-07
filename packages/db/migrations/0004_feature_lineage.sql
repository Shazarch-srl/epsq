-- Lineage between different features (ADR-0018): a piece split off a feature, or a feature
-- merged into another, derives from it. CityGML Versioning has no place for this; the PROV
-- export writes it as prov:wasDerivedFrom. Append-only, like the rest of the ledger.
begin;
create table groma.feature_lineage (
  change_set_id  uuid not null references groma.change_set (id),
  objectid       text not null,
  derived_from   text not null,
  primary key (change_set_id, objectid, derived_from),
  foreign key (change_set_id, objectid) references groma.feature_change (change_set_id, objectid)
);
create index feature_lineage_derived_from on groma.feature_lineage (derived_from);
create trigger feature_lineage_append_only before update or delete on groma.feature_lineage
  for each row execute function groma.forbid_change();
commit;
