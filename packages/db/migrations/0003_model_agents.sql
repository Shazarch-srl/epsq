-- Language models are agents too (ADR-0014): one agent per provider and exact model id, so
-- concurrent first requests through the MCP endpoint cannot create two.
begin;
create unique index agent_model on groma.agent (model_provider, model_id) where kind = 'llm';
commit;
