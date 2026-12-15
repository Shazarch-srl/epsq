# ADR-0036: The agent reads everything and writes only drafts

- Status: Proposed
- Date: 2026-12-14
- Revises [ADR-0007](0007-llm-tools-propose-humans-commit.md): its fixed set of four tools and
  its refusal of SQL for reading

## Context

ADR-0007 gave language models four tools (`find`, `propose`, `map_import`, `explain`) and no
SQL, to keep them away from data they could damage. In practice the tools limit what a model
can tell people far more than what it can change. A model cannot count features by attribute
value, read what the completeness profile finds, check geometry, follow a draft across
questions or use most of the editor's tools (land use, trees, objects, building parts,
windows and doors, class changes, removal). People expect a conversational agent to query,
model, import, export and analyse their city model.

The risk lies in writing. Reading cannot change the model, the ledger or anyone's work.
Writing is already confined by invariants that do not depend on which tool is called. Every
change is a domain operation in a draft change set (ADR-0004). Drafts are validated like any
other. Geometry comes from the kernel (ADR-0006). Only a person commits (ADR-0007, enforced in
`@epsq/core` and by the ledger's triggers). Every operation records the model, the person it
works for and their words (ADR-0014). Every proposed value states where its source says so
(ADR-0035).

## Decision

- **One tool registry** (`apps/server/src/agent/`) serves MCP clients and the editor's
  assistant. Each tool is one module and declares its access: `read` or `draft`.
- **Read tools may read everything** the database role can: the model, the registry, the
  profile's findings, history and the ledger. This includes a `sql` tool for questions the
  other tools cannot answer. It runs as one statement in a read-only transaction, with a
  statement timeout and a cap on rows, on a connection closed afterwards so that nothing it
  sets stays. Tools in registry terms remain the first choice and say so in their
  descriptions.
- **Draft tools write only drafts**, through domain operations:
  - `propose` takes a catalogue of operations, one module each, covering every editing tool
    of the editor. A new capability becomes a new entry in the catalogue, not a new tool,
    as ADR-0007 intended.
  - An agent may add to a draft that is still open, named by id, so that one draft can grow
    over several questions. It may take back a draft's steps the way the editor's Undo does,
    by appending compensating operations; the journal keeps every step.
- **No tool commits, waives a finding or discards a change set.** These stay with the person,
  in the editor.
- Draft tools are offered only when a person is identified and the database may be written
  (ADR-0014).

## Consequences

- Questions about the model are answered from the data, including counts, statistics and
  ledger queries, without new endpoints for each.
- A model that reads with SQL sees the `citydb` and `epsq` schemas as they are, and must
  learn them. The descriptions point it to the registry tools first.
- The guardrails sit where damage could happen, so adding a read tool needs no new safety
  argument. Adding a draft operation does: it must go through the kernel and the domain
  operations.
- The catalogue grows with the editor. An editing tool without a catalogue entry is a gap
  for the agent, to be listed in the roadmap.
