# packages/schema

Registry of CityGML classes and data types, built from 3DCityDB v5 metadata
(OBJECTCLASS, DATATYPE, NAMESPACE, ADE, codelists). See ADR-0002 and
`docs/architecture/schema-registry.md`.

- This package must not contain CityGML class or property names in logic. Names appear only in
  test fixtures.
- Inheritance is resolved here and nowhere else (`effectiveProperties`).
- When 3DCityDB is upgraded, regenerate the reference fixture and review the diff.
