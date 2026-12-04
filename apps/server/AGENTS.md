# apps/server

HTTP API for the editor and MCP server for LLM tools.

- Handlers are thin: parse input, call `@gromatica/core` / `@gromatica/db`, return. No domain logic here.
- The LLM tool set is fixed by ADR-0007 (`find`, `propose`, `map_import`, `explain`).
  Adding a tool needs an ADR; adding a domain operation does not.
- No endpoint commits a change set on behalf of a non-person agent.
