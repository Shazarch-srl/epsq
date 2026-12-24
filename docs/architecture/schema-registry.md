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
  (`code`, `definition`). 3DCityDB 5.2.0 installs three SIG3D building codelists (class,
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

Since 3DCityDB 5.2.0 a property may also give its multiplicity, `minOccurs` (0 when absent)
and `maxOccurs` (unbounded when absent); the registry does not read it yet. 3DCityDB 5.1.4
gave `core:AbstractObject.codeSpace` the parent `objectId`; 5.2.0 corrected it to
`identifier`, and databases made with 5.1.4 keep the old mapping until upgraded.

## What `@epsq/schema` provides

- `fromCityDbMetadata(rows)` — build a registry from the metadata tables, returning every
  problem (unknown namespace, missing superclass, cycle) instead of guessing.
- `createRegistry({classes, types})`, `effectiveProperties(registry, className)`,
  `effectiveType(registry, typeName)` — own + inherited definitions, nearest one wins.
- `@epsq/db`: `readMetadata(db)` / `loadRegistry(db)` read the rows from a live database;
  `interpretProperties` turns PROPERTY rows into values using the registry alone, with no
  class-specific code.
- Reference fixture: `packages/schema/fixtures/citydb-metadata.json`, exported from the dev
  database with `pnpm --filter @epsq/db fixture` (PG\* variables pointing at it).
- `registry.codelists` (by URL, entries merged when one URL serves several types) and
  `codeDefinition(registry, codeSpace, code)`; `interpretProperties` adds the `definition` of
  a code whose code space is a registered codelist, and the inspector shows it.
- The presentation layer (ADR-0016, `src/presentation.ts`): `faceOf(name)` gives a class its
  plain label, icon, module and module colour, with fallbacks to the module and to a neutral
  face; `classLabel`, `standardUrl` and `moduleUrl` (links into OGC 20-010). Other labels are
  still derived from names (`bldg:roofType` → "Roof type") and registry descriptions are the
  definitions shown in the inspector.
- `registry.namespaces` gives the alias of each registered namespace URI, by which CityGML files
  name classes and properties (`@epsq/citygml`).
- `propertyDef(registry, className, property, type)` finds a property's definition. A generic
  attribute (`gen:` and the name the data gives it) is declared by no class: its definition takes
  the type of its value.
- `propertyViews` says which class declares each property (`declaredBy`), own or inherited.

## How the standard can change, and what we do

| Change                                         | Effect in EPSq                                                                                                                                                           |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 3DCityDB minor release adds/adjusts metadata   | Regenerate fixture, review diff, no code change expected                                                                                                                 |
| ADE registered in the database                 | New classes/properties appear in forms, layers and `find` automatically (`ade.db.test.ts`); properties added to existing classes through `ADEOf…` hooks are not yet read |
| New codelist values                            | Appear in pickers automatically                                                                                                                                          |
| New CityGML major version (new 3DCityDB major) | New ADR; registry format may change; geometry tools reviewed per class                                                                                                   |

## Code spaces

In CityGML 3.0 a code list is an enumeration whose valid values are defined in a separate
register; a code list value is the value plus a link or identifier of that register (OGC
20-010 §6.2.1). The basic type `Code` carries it: a string with an optional `codeSpace`, a URI
of "an authority that controls the term" (§8.2.2.1, `codeSpace: URI [0..1]`); in GML it is
`gml:CodeType` (OGC 21-006r2). Any authority's code space is therefore valid. EPSq
follows that at this stage:

- A code in a **registered** code space (a `CODELIST.url`) is resolved to its definition and
  must be one of the list's entries (`semantic.codelist-value`).
- A code in **any other** code space is accepted as is and not checked: EPSq cannot know its
  entries. The editor offers "Another code space…" for it.
- A code **without** a code space is shown raw and not checked. Real data does this: Berlin and
  Bavarian LoD2 (AdV profile, delivered as CityGML 1.0 and mapped to 3.0 by citydb-tool) give
  AdV codes such as `31001_1010` and no
  `codeSpace`; their lists are fixed by the AdV profile, not by the values.

A project can declare in its profile which registered list applies to a property's codes that
have no code space (`codeLists`, ADR-0013); those codes are then checked and shown like the
others. That declaration is project data, never code (ADR-0002). A list that 3DCityDB does not ship
is registered once per database, as data rows of its codelist module, from the GML dictionary
that publishes it: `pnpm --filter @epsq/db register-codelist <file.xml> <url> <type>`, with
the PG* variables naming the database. The URL is the list's identifier, the one the
profile names. `parseDictionary` reads both conventions in use: SIG3D's (the name is the code,
the description its meaning) and AdV's (the name with a code space is the code, the other
name its meaning). The Berlin case registers AdV's function and roof type lists this way.

## Known limitations

- Choosing a code needs to know which codelist a property uses. When the value already has a
  code space, that codelist is used. Otherwise the binding comes from the project's
  completeness profile (`codeLists`, see `validation.md`), never from code.
- ADE registration in 3DCityDB v5 is manual SQL today and citydb-tool does not yet import or
  export ADE data. EPSq can edit ADE properties once registered; import/export of ADE content
  is a later milestone.
