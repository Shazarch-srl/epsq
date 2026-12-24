# Architecture overview

EPSq Desktop runs all of this on the person's computer: its shell (`apps/desktop`) starts the
server, gives it its settings and shows the editor
([ADR-0034](../adr/0034-epsq-is-a-desktop-application-its-server-is-the-engine.md)). The database is
there too, or one they connect to.

```
 Blender add-on ──import package──┐
                                  ▼
 Editor (apps/web)     ◄──HTTP──► Server (apps/server) ◄──MCP──► LLM clients
   │  schema · geometry ·            │  HTTP API + MCP tools        (Anthropic, OpenAI,
   │  core · validation              │                               local models)
   │  (instant feedback)             ▼
   │                          @epsq/db ──SQL──► PostgreSQL / PostGIS
   │                                              ├─ citydb schema  (3DCityDB v5, untouched)
   └── 3D Tiles context ◄── citydb-3dtiler /       └─ epsq schema    (ledger: agents, sources,
                            pg2b3dm                                   change sets, operations,
                                                                      feature changes, findings)
```

## Flow of an edit

1. The user (or an LLM tool) opens or continues a **draft change set** with an intent and
   sources.
2. Each action is a **domain operation** (`@epsq/core`) appended to the change set; the web app
   applies it locally for instant feedback.
3. `@epsq/validation` runs the affected rules after every operation; findings show in the UI.
4. On **commit** (a person only), the server re-applies the operations against the current
   database state, re-validates, and in one transaction: writes new FEATURE rows (new versions
   of edited and reshaped features, ADR-0010 and ADR-0017, and created features, ADR-0012),
   terminates previous versions, fills 3DCityDB lineage columns, and writes the ledger.
5. Conflicts (a feature changed since the draft started) block the commit and are shown for
   resolution.

## Which surfaces continue when a shape changes

A geometry tool that reshapes a current feature declares which contained features continue
by keeping their objectids; the commit never matches them by geometry (ADR-0017). Each tool
states its rule here:

- **Roof correction** (`correctRoof`, `@epsq/geometry`), rule B: the footprint stays; the
  ground surface and every wall, interior wall or closure surface standing on a footprint edge keep their
  objectid and class; the roof's surfaces and any surface not standing on the footprint are
  terminated, and the new roof's surfaces are created.

- **Adding building parts** ([ADR-0020](../adr/0020-model-building-parts-with-classified-contacts.md)),
  to a building, bridge or tunnel, whichever class the registry says contains parts of its
  own kind ([ADR-0027](../adr/0027-edit-every-construction-not-only-buildings.md)):
  the parent and existing parts continue. A first part takes ownership of the copied
  envelope of a building previously modeled as one volume, including its LoD 2 terrain
  intersection curve when present. A wall keeps its ID on its exposed remainder. The virtual
  closure has a new ID, and a wall fully replaced by it ends. A building the open change set
  creates takes parts too: its parts are drawn again from the inputs its tool recorded
  (`draft-building.ts`), and its `create-feature` is replaced by one with the new part.

- **Surface class** (`classifySurfaces`, `@epsq/geometry`): a feature keeps its class for its
  whole life, so each boundary surface given another class ends and a new surface with a new
  objectid takes its LoD 2 polygons, holes included. Every other surface keeps its objectid,
  class and polygons, and the solid is rewritten over the same polygons. A surface with an
  LoD 3 shell, openings, attributes, a texture or references is refused, as a new surface
  would not carry them.

- **Construction class** (`change-feature-class`,
  [ADR-0028](../adr/0028-change-the-class-of-a-construction.md)): a construction given the
  class of another construction ends, and the commit's copy of its tree takes the new class
  and a new objectid. Surfaces, openings and textures keep theirs; the properties the old
  class declares and the new one lacks are left out, as the operation lists them, and the
  ledger records the new feature as derived from the old.

## Package responsibilities

See the repository map in `AGENTS.md`. Packages are pure and run in both browser and server;
only `@epsq/db` and the apps perform I/O.

## Key documents

- [Data reliability and provenance](data-reliability.md)
- [Schema registry and standard evolution](schema-registry.md)
- [Validation and completeness](validation.md)
- [LLM tools](llm-tools.md)
- [CityGML, Blender and GeoJSON imports](imports.md)
- [Architecture decisions](../adr/README.md)
