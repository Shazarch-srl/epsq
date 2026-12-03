# Schema registry and standard evolution

## Source of truth

3DCityDB v5 registers the conceptual model in its metadata module
(<https://docs.3dcitydb.org/1.2/3dcitydb/metadata-module/>):

- `NAMESPACE` — aliases (`core`, `bldg`, `tran`, `veg`, `vers`, …) and URIs, with `ade_id`.
- `OBJECTCLASS` — every feature class (abstract ones included): `classname`, `namespace_id`,
  `is_abstract`, `is_toplevel`, `superclass_id`, `ade_id`, and `schema` (JSON mapping).
- `DATATYPE` — simple and complex data types, same layout.
- `ADE` — registered extensions.
- Codelist module — codelists and their entries.

The JSON mapping of a class lists its _own_ properties: `name`, `namespace`, `description`,
either a `type` (a DATATYPE identifier) or an inline `value` (column + type), and for feature or
geometry properties a `target` and a `relationType` (`contains` | `relates`). Inherited
properties come from the superclass chain.

## What `@groma/schema` provides

- `createRegistry(classes)` — build from rows read by `@groma/db`.
- `effectiveProperties(registry, className)` — own + inherited properties, nearest class wins.
- (M0) loaders for DATATYPE and codelists; (M1) labels/help layer for the UI.

## How the standard can change, and what we do

| Change                                         | Effect in Groma                                                        |
| ---------------------------------------------- | ---------------------------------------------------------------------- |
| 3DCityDB minor release adds/adjusts metadata   | Regenerate fixture, review diff, no code change expected               |
| ADE registered in the database                 | New classes/properties appear in forms and `find` automatically        |
| New codelist values                            | Appear in pickers automatically                                        |
| New CityGML major version (new 3DCityDB major) | New ADR; registry format may change; geometry tools reviewed per class |

## Known limitation

ADE registration in 3DCityDB v5 is manual SQL today and citydb-tool does not yet import or
export ADE data. Groma can edit ADE properties once registered; import/export of ADE content is
a later milestone.
