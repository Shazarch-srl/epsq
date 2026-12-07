-- Lineage between different features (ADR-0018): a piece split off a feature, or a feature
-- merged into another, derives from it. CityGML Versioning has no place for this; the PROV
-- export writes it as prov:wasDerivedFrom. Append-only, like the rest of the ledger.
begin;
create table epsq.feature_lineage (
  change_set_id  uuid not null references epsq.change_set (id),
  objectid       text not null,
  derived_from   text not null,
  primary key (change_set_id, objectid, derived_from),
  foreign key (change_set_id, objectid) references epsq.feature_change (change_set_id, objectid)
);
create index feature_lineage_derived_from on epsq.feature_lineage (derived_from);
create trigger feature_lineage_append_only before update or delete on epsq.feature_lineage
  for each row execute function epsq.forbid_change();
commit;
