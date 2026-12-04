# ADR-0001: 3DCityDB v5 is the system of record

- Status: Accepted
- Date: 2026-12-03

## Context

Existing CityGML editors (SketchUp CityEditor, the Blender add-ons by virtualcitySYSTEMS and
HCU Hamburg) follow an _import → edit → export_ loop: the model lives in the host application
and the database is a file-like target. This fails for large, long-lived city models: scenes do
not scale, concurrent work is impossible, and history is lost between exports.

3DCityDB v5 (released 2025, current 5.1.x) stores CityGML 3.0/2.0/1.0 in a generic relational
schema (FEATURE, PROPERTY, GEOMETRY_DATA, …) with machine-readable metadata (OBJECTCLASS,
DATATYPE, NAMESPACE, ADE, codelists).

## Decision

- The connected 3DCityDB v5 database is the only source of truth. Gromatica loads what it needs
  (by area or query), edits it, and writes changes back as change sets.
- Gromatica never alters the `citydb` schema. Its own data (provenance, change sets, findings) lives
  in a separate `groma` schema in the same database (see ADR-0004).
- Data written by Gromatica must remain readable by standard 3DCityDB tooling (citydb-tool, WFS,
  3D Tiles generators) without Gromatica installed.

## Consequences

- We depend on 3DCityDB's release cycle; schema changes upstream are absorbed through the
  metadata-driven registry (ADR-0002), not code rewrites.
- File formats (CityGML, CityJSON) are import/export channels, never the working copy.
- Integration tests run against the official `3dcitydb/3dcitydb-pg` Docker image.
