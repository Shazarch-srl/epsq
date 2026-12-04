# Architecture overview

```
 Blender add-on ──import package──┐
                                  ▼
 Web editor (apps/web) ◄──HTTP──► Server (apps/server) ◄──MCP──► LLM clients
   │  schema · geometry ·            │  HTTP API + MCP tools        (Anthropic, OpenAI,
   │  core · validation              │                               local models)
   │  (instant feedback)             ▼
   │                          @gromatica/db ──SQL──► PostgreSQL / PostGIS
   │                                              ├─ citydb schema  (3DCityDB v5, untouched)
   └── 3D Tiles context ◄── citydb-3dtiler /       └─ groma schema   (ledger: agents, sources,
                            pg2b3dm                                   change sets, operations,
                                                                      feature changes, findings)
```

## Flow of an edit

1. The user (or an LLM tool) opens or continues a **draft change set** with an intent and
   sources.
2. Each action is a **domain operation** (`@gromatica/core`) appended to the change set; the web app
   applies it locally for instant feedback.
3. `@gromatica/validation` runs the affected rules after every operation; findings show in the UI.
4. On **commit** (a person only), the server re-applies the operations against the current
   database state, re-validates, and in one transaction: writes new FEATURE rows (new versions
   of edited features, ADR-0010, and created features, ADR-0012), terminates previous
   versions, fills 3DCityDB lineage columns, and writes the ledger.
5. Conflicts (a feature changed since the draft started) block the commit and are shown for
   resolution.

## Package responsibilities

See the repository map in `AGENTS.md`. Packages are pure and run in both browser and server;
only `@gromatica/db` and the apps perform I/O.

## Key documents

- Data reliability and provenance: `data-reliability.md`
- Schema registry and standard evolution: `schema-registry.md`
- Validation and completeness: `validation.md`
- LLM tools: `llm-tools.md`
- Blender interoperability: `blender-interop.md`
- Decisions: `../adr/`
