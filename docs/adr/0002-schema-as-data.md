# ADR-0002: The CityGML schema is data, not code

- Status: Accepted
- Date: 2026-12-03

## Context

The tools we studied hard-code class and attribute names (`bldg:measuredHeight`,
`bldg:roofType`, …) in thousands of lines of import/export code. Coverage is therefore limited
to the modules someone had time to write (usually Building), ADEs are unsupported, and each
revision of the standard means a rewrite.

3DCityDB v5 already registers every CityGML 3.0 class and data type in OBJECTCLASS and
DATATYPE, each with a JSON mapping (`schema` column) listing properties, types, targets,
relation types (`contains` / `relates`) and the superclass chain. ADEs are registered the same
way, linked by `ade_id`. Codelists have their own module.

## Decision

- `@gromatica/schema` builds a **registry** at runtime from the connected database's metadata.
  It resolves inheritance (effective properties = own + all superclasses).
- UI forms, validation rules about cardinality/types, the LLM tool catalogue and import mappings
  are all derived from the registry.
- Application code must not branch on concrete class names, with one exception: geometry
  authoring tools (ADR-0006) target specific classes, and declare that target explicitly in one
  place per tool.
- A snapshot of the registry for a reference database is committed as a test fixture, so that
  upstream changes show up as a reviewable diff.

## Consequences

- Comprehensiveness (all modules, ADEs) comes "for free" for attributes and relations; only
  geometry authoring needs per-class work.
- Human-friendly labels and help texts are a separate, translatable layer keyed by qualified
  class/property name; missing labels fall back to the CityGML name.
- We must verify the metadata JSON on every 3DCityDB upgrade (fixture diff in CI).
