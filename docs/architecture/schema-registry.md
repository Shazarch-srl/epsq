# Schema registry and standard evolution

## Source of truth

3DCityDB v5 registers the conceptual model in its metadata module
(<https://docs.3dcitydb.org/1.2/3dcitydb/metadata-module/>):

- `NAMESPACE` — aliases (`core`, `bldg`, `tran`, `veg`, `vers`, …) and URIs, with `ade_id`.
- `OBJECTCLASS` — every feature class (abstract ones included): `classname`, `namespace_id`,
  `is_abstract`, `is_toplevel`, `superclass_id`, `ade_id`, and `schema` (JSON mapping).
- `DATATYPE` — simple and complex data types, same layout.
- `ADE` — registered extensions.
- `CODELIST` / `CODELIST_ENTRY` — codelists, each identified by its `url`, with the CityGML
  data type it serves (`codelist_type`, e.g. `bldg:BuildingFunctionValue`) and its entries
  (`code`, `definition`). 3DCityDB 5.1.4 installs three SIG3D building codelists (class,
  function, usage).

Codelists are linked to values only by convention: a `core:Code` value keeps its code space
in `val_codespace`, and the codelist whose `url` equals that code space defines it
(<https://docs.3dcitydb.org/1.2/3dcitydb/codelist-module/>). Nothing in the metadata says
which codelist a property _should_ use: `bldg:function` is mapped as a plain `core:Code`.

The JSON mapping of a class lists its _own_ properties: `name`, `namespace` (a namespace
**URI**, resolved to its alias through `NAMESPACE`), `description`, either a `type` (a DATATYPE
name) or an inline `value` (`{type, column}`), and for feature or geometry properties a
`target` and a `relationType` (`contains` | `relates`). A property may name its `parent` by
**0-based index** into the same list (e.g. `codeSpace` → `identifier`). Inherited properties
come from the superclass chain. A DATATYPE says where its value lives: a `val_*` column
(`value.column`), a child property (`value.property`), or a join to another table
(`join.table`, `join.fromColumn`: feature, geometry, address, …).

Upstream anomaly (3DCityDB 5.1.4): in `core:AbstractObject` the `codeSpace` property points to
index 1 (`objectId`) instead of 2 (`identifier`). We keep the spec's semantics and pin the
anomaly in `citydb-metadata.test.ts` so an upstream fix shows up as a test change.

## What `@groma/schema` provides

- `fromCityDbMetadata(rows)` — build a registry from the metadata tables, returning every
  problem (unknown namespace, missing superclass, cycle) instead of guessing.
- `createRegistry({classes, types})`, `effectiveProperties(registry, className)`,
  `effectiveType(registry, typeName)` — own + inherited definitions, nearest one wins.
- `@groma/db`: `readMetadata(db)` / `loadRegistry(db)` read the rows from a live database;
  `interpretProperties` turns PROPERTY rows into values using the registry alone, with no
  class-specific code.
- Reference fixture: `packages/schema/fixtures/citydb-metadata.json`, exported from the dev
  database with `pnpm --filter @groma/db fixture` (PG\* variables pointing at it).
- `registry.codelists` (by URL, entries merged when one URL serves several types) and
  `codeDefinition(registry, codeSpace, code)`; `interpretProperties` adds the `definition` of
  a code whose code space is a registered codelist, and the inspector shows it.
- A labels/help layer for the UI (M1). Until then the UI derives labels from names
  (`bldg:roofType` → "Roof type") and shows registry descriptions as help.

## How the standard can change, and what we do

| Change                                         | Effect in Groma                                                        |
| ---------------------------------------------- | ---------------------------------------------------------------------- |
| 3DCityDB minor release adds/adjusts metadata   | Regenerate fixture, review diff, no code change expected               |
| ADE registered in the database                 | New classes/properties appear in forms and `find` automatically        |
| New codelist values                            | Appear in pickers automatically                                        |
| New CityGML major version (new 3DCityDB major) | New ADR; registry format may change; geometry tools reviewed per class |

## Known limitations

- Choosing a code needs to know which codelist a property uses. When the value already has a
  code space, that codelist is used. Otherwise the binding comes from the project's
  completeness profile ("which codelists are allowed", see `validation.md`), never from code.
- ADE registration in 3DCityDB v5 is manual SQL today and citydb-tool does not yet import or
  export ADE data. Groma can edit ADE properties once registered; import/export of ADE content
  is a later milestone.
