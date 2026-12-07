-- EPSq ledger: agents, sources, change sets, operations, feature changes, findings.
-- Lives in its own schema and never alters `citydb` (ADR-0001, ADR-0004).
-- Lifecycle rules mirror packages/core/src/change-set.ts: keep both in sync.
-- See docs/architecture/data-reliability.md.

begin;

create schema if not exists epsq;  -- may already exist: migrate.sh tracks migrations there

create table epsq.agent (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null check (kind in ('person', 'software', 'llm')),
  name            text not null check (btrim(name) <> ''),
  version         text,
  model_provider  text,
  model_id        text,
  created_at      timestamptz not null default now(),
  constraint llm_has_model check (kind <> 'llm' or (model_provider is not null and model_id is not null))
);

create table epsq.source (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('dataset', 'survey', 'import', 'derived', 'manual', 'llm')),
  title        text not null check (btrim(title) <> ''),
  uri          text,
  license      text,
  crs          text,
  captured_at  timestamptz,
  accuracy_m   double precision check (accuracy_m is null or accuracy_m >= 0),
  checksum     text,
  metadata     jsonb not null default '{}',
  created_at   timestamptz not null default now()
);

create table epsq.change_set (
  id                  uuid primary key default gen_random_uuid(),
  intent              text not null check (btrim(intent) <> ''),
  status              text not null default 'draft'
                        check (status in ('draft', 'validated', 'committed', 'rejected')),
  author_id           uuid not null references epsq.agent (id),
  committed_by        uuid references epsq.agent (id),
  created_at          timestamptz not null default now(),
  committed_at        timestamptz,
  validation_summary  jsonb,
  constraint commit_fields check (
    (status = 'committed') = (committed_by is not null and committed_at is not null)
  )
);

create table epsq.change_set_source (
  change_set_id  uuid not null references epsq.change_set (id),
  source_id      uuid not null references epsq.source (id),
  role           text not null default 'primary',
  primary key (change_set_id, source_id)
);

create table epsq.operation (
  change_set_id  uuid not null references epsq.change_set (id),
  seq            integer not null check (seq > 0),
  name           text not null,
  params         jsonb not null,
  agent_id       uuid not null references epsq.agent (id),
  created_at     timestamptz not null default now(),
  primary key (change_set_id, seq)
);

-- Feature versions produced by a change set. No foreign keys into citydb on purpose:
-- other tools may remove rows there; the ledger must survive.
create table epsq.feature_change (
  change_set_id        uuid not null references epsq.change_set (id),
  objectid             text not null,
  kind                 text not null check (kind in ('create', 'modify', 'terminate')),
  previous_feature_id  bigint,
  new_feature_id       bigint,
  primary key (change_set_id, objectid),
  constraint create_has_no_previous check ((kind = 'create') = (previous_feature_id is null)),
  constraint terminate_has_no_new check ((kind = 'terminate') = (new_feature_id is null))
);
create index feature_change_objectid on epsq.feature_change (objectid);

create table epsq.finding (
  id             uuid primary key default gen_random_uuid(),
  rule_id        text not null,
  rule_version   integer not null check (rule_version > 0),
  severity       text not null check (severity in ('error', 'warning', 'info')),
  objectid       text,
  feature_id     bigint,
  change_set_id  uuid references epsq.change_set (id),
  message        text not null,
  details        jsonb not null default '{}',
  status         text not null default 'open' check (status in ('open', 'resolved', 'waived')),
  waiver_reason  text,
  waived_by      uuid references epsq.agent (id),
  detected_at    timestamptz not null default now(),
  closed_at      timestamptz,
  constraint waiver_fields check (
    status <> 'waived' or (btrim(coalesce(waiver_reason, '')) <> '' and waived_by is not null)
  ),
  constraint closed_fields check ((status = 'open') = (closed_at is null))
);
create index finding_open_by_objectid on epsq.finding (objectid) where status = 'open';

-- Append-only tables -------------------------------------------------------------------------

create function epsq.forbid_change() returns trigger language plpgsql as $$
begin
  raise exception 'epsq.% is append-only', tg_table_name;
end $$;

create trigger operation_append_only before update or delete on epsq.operation
  for each row execute function epsq.forbid_change();
create trigger feature_change_append_only before update or delete on epsq.feature_change
  for each row execute function epsq.forbid_change();
create trigger change_set_no_delete before delete on epsq.change_set
  for each row execute function epsq.forbid_change();

-- Change set lifecycle ------------------------------------------------------------------------

create function epsq.guard_change_set() returns trigger language plpgsql as $$
begin
  if old.status in ('committed', 'rejected') then
    raise exception 'change set % is % and cannot change', old.id, old.status;
  end if;
  if new.status is distinct from old.status and (old.status, new.status) not in (
    ('draft', 'validated'), ('validated', 'draft'), ('validated', 'committed'),
    ('draft', 'rejected'), ('validated', 'rejected')
  ) then
    raise exception 'change set % cannot go from % to %', old.id, old.status, new.status;
  end if;
  if new.author_id <> old.author_id or new.created_at <> old.created_at then
    raise exception 'change set % author and creation time are immutable', old.id;
  end if;
  if new.status = 'committed' and (select kind from epsq.agent where id = new.committed_by) <> 'person' then
    raise exception 'change set % can only be committed by a person', old.id;
  end if;
  return new;
end $$;

create trigger change_set_lifecycle before update on epsq.change_set
  for each row execute function epsq.guard_change_set();

-- Operations and sources may only be added to drafts.
create function epsq.require_draft() returns trigger language plpgsql as $$
begin
  if (select status from epsq.change_set where id = new.change_set_id) <> 'draft' then
    raise exception 'change set % is not a draft', new.change_set_id;
  end if;
  return new;
end $$;

create trigger operation_requires_draft before insert on epsq.operation
  for each row execute function epsq.require_draft();
create trigger source_link_requires_draft before insert or update or delete on epsq.change_set_source
  for each row execute function epsq.require_draft();

-- Findings: only open findings change, and only to resolved or waived.
create function epsq.guard_finding() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'findings are never deleted; resolve or waive them';
  end if;
  if old.status <> 'open' then
    raise exception 'finding % is % and cannot change', old.id, old.status;
  end if;
  if (new.rule_id, new.rule_version, new.message, new.details, new.objectid, new.detected_at)
     is distinct from
     (old.rule_id, old.rule_version, old.message, old.details, old.objectid, old.detected_at) then
    raise exception 'finding % content is immutable', old.id;
  end if;
  if new.status = 'waived' and (select kind from epsq.agent where id = new.waived_by) <> 'person' then
    raise exception 'finding % can only be waived by a person', old.id;
  end if;
  return new;
end $$;

create trigger finding_lifecycle before update or delete on epsq.finding
  for each row execute function epsq.guard_finding();

commit;
