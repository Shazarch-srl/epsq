# ADR-0007: LLM tools act only through domain operations; humans commit

- Status: Accepted. Tool set and reading revised by [ADR-0036](0036-the-agent-reads-everything-and-writes-only-drafts.md)
- Date: 2026-12-03

## Context

LLMs are good at intent ("add a 4-storey building here with a hipped roof", "map this CSV to
Building attributes") and bad at precise geometry and at noticing their own mistakes. Existing
3DCityDB LLM work (e.g. TUM's 3dcitydb-mcp-server) is read-only for this reason.

## Decision

- A small, fixed tool set (see `docs/architecture/llm-tools.md`): `find`, `propose`,
  `map_import`, `explain`. No tool executes raw SQL or writes to `citydb` directly.
- `propose` and `map_import` produce **draft change sets** made of the same domain operations a
  human would use. They are validated like any other change set.
- Only a person can commit (enforced in `@epsq/core` and in the ledger).
- Tools are exposed through MCP and through the in-app command bar with provider adapters, so
  Anthropic and OpenAI models (and local ones) are interchangeable.
- Every LLM-originated operation records provider, model id and the user's instruction.

## Consequences

- LLM output can never bypass validation or provenance.
- The tool set stays small; new capabilities become new _domain operations_, not new tools.
