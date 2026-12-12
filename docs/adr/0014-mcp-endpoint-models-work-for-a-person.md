# ADR-0014: Serve MCP from the API server; a model works for the identified person

- Status: Proposed
- Date: 2026-12-04
- The person is the one the server is started for, not a proxy's, since [ADR-0034](0034-epsq-is-a-desktop-application-its-server-is-the-engine.md)

## Context

ADR-0007 fixes what LLM tools may do (`find`, `propose`, `map_import`, `explain`; drafts only;
a person commits). It leaves open how clients reach them, who the ledger records as acting,
and how the person behind a request is known.

MCP clients (Claude, ChatGPT, IDEs, local agents) speak JSON-RPC 2.0 over the Streamable HTTP
transport (MCP specification, "Transports", revision 2025-06-18 and later). A server may
answer each POST with a single JSON response instead of a stream, and sessions are optional.
The official TypeScript SDK would add a dependency tree for three methods we need
(`initialize`, `tools/list`, `tools/call`).

People are identified by a trusted proxy header (ADR-0011). An MCP client cannot vouch for
which model it runs; the model itself can state its model id.

## Decision

- The API server answers MCP at `POST /mcp`, written directly on Hono: JSON responses, no
  sessions, no server-initiated messages. It speaks protocol revisions 2025-11-25, 2025-06-18
  and 2025-03-26, and refuses requests whose `Origin` is not the server's own host.
- `/mcp` sits behind the same proxy as the editor. The person the proxy identifies is the
  person the model works for; without one, only read-only tools work.
- A model is an agent of kind `llm`, one per provider and exact model id, as the model states
  them in each writing call. The change set it opens is authored by that agent; every
  operation it appends is attributed to it and carries the person's instruction and name
  (`instruction`, `requestedBy`) in its parameters.
- In `@epsq/server` a draft step is taken by an `Actor`: a person or a model working for
  one. Commit, reject and waive accept only a person, so the type system and the ledger
  trigger (`committed_by` must be a person) both keep models from committing.
- In the editor's command bar the server calls the configured model itself, so it records
  that model's id and the person's exact words rather than what the model states.
- New geometry from `propose` goes through the building kernel (footprint, heights, roof
  type); a model never passes raw surfaces.

## Consequences

- Any MCP client works with no EPSq-specific code; nothing new to install on the server.
- The recorded model id is what the model says it is. It is evidence, not proof; the person
  who committed remains accountable.
- Streaming progress, resources, prompts and sampling are not offered. Adding them means
  revisiting this ADR or adopting the SDK.
- A model's drafts appear in the editor like anyone's, attributed to the model, and wait for
  the person's review.
