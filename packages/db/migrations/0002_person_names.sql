-- People are identified by name (ADR-0011): one agent per person name, so concurrent first
-- requests by the same person cannot create two agents.
begin;
create unique index agent_person_name on groma.agent (name) where kind = 'person';
commit;
