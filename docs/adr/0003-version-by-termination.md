# ADR-0003: Version features by termination; never update in place or hard-delete

- Status: Proposed — confirm in M0 that citydb-tool exports and 3D Tiles generators can filter
  terminated rows as we expect.
- Date: 2026-12-03

## Context

3DCityDB v5 FEATURE rows carry `creation_date` / `termination_date` (database time) and
`valid_from` / `valid_to` (real-world time). A non-null `termination_date` marks a version as
inactive without deleting it; the documentation calls this the historization mechanism.
CityGML 3.0 also has a Versioning module (`vers` namespace) for exchanging history.

Large multi-source models suffer most from silent overwrites: nobody can say what a feature
looked like before, who changed it, or why.

## Decision

- A modification commits a **new FEATURE row** with the same `objectid` and terminates the
  previous row (sets `termination_date`) in the same transaction.
- A deletion only terminates. Groma never issues `DELETE` or in-place `UPDATE` on
  `citydb.feature` rows of committed data.
- The "current" model is `termination_date IS NULL`. All read paths must apply this filter
  through one shared function in `@groma/db`.
- Each new row gets `lineage`, `updating_person`, `reason_for_update` and
  `last_modification_date` filled from its change set (ADR-0004).

## Consequences

- Full history is queryable in plain SQL and exportable as CityGML 3.0 versions.
- The database grows with every edit; we need a documented archival strategy before
  production use.
- Third-party tools that ignore `termination_date` would see old versions — this is what the
  M0 verification must rule out or document.
