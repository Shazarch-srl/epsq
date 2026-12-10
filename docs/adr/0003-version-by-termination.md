# ADR-0003: Version features by termination; never update in place or hard-delete

- Status: Accepted (2026-12-03), after the M0 verification below.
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
- A deletion only terminates. EPSq never issues `DELETE` or in-place `UPDATE` on
  `citydb.feature` rows of committed data.
- The "current" model is `termination_date IS NULL`. All read paths must apply this filter
  through one shared function in `@epsq/db`.
- Each new row gets `lineage`, `updating_person`, `reason_for_update` and
  `last_modification_date` filled from its change set (ADR-0004).

The Inspector can propose an explicit removal for one current top-level feature at a time.
The proposal names the version seen by the person. The commit ends that version and its
contained features together, without creating successors. It refuses the operation if
a feature that will remain current still references a row being ended. References removed
by other edits in the same commit no longer count. In the Change set panel, the removal
links to the version that ended.

## Consequences

- Full history is queryable in plain SQL and exportable as CityGML 3.0 versions.
- The database grows with every edit; we need a documented archival strategy before
  production use.
- Third-party tools that ignore `termination_date` see old versions. The verification below
  found one such tool (pg2b3dm); it is used only through a current-only view or filter.
- Termination metadata overwrites the terminated row's own provenance columns. The
  history of who changed what, and why, therefore lives in the `epsq` ledger (ADR-0004),
  not in FEATURE columns.

## Verification (M0, 2026-12-03)

Dev stack: 3DCityDB 5.1.4, citydb-tool 1.4.1, pg2b3dm 2.28.0.

- **The pattern itself.** citydb-tool reimported a modified building (roof raised 3 m) with
  `import citygml -m terminate`. This produced new FEATURE rows with the same `objectid`
  for the building and its 11 surfaces, and terminated the 12 old rows. Nothing was deleted.
- **Old rows lose their provenance.** On the terminated rows, `reason_for_update` became
  "Duplicate deletion" and `updating_person` the database user. The original values of the
  old version were overwritten. When EPSq commits, it sets only `termination_date` on the
  old row and keeps the full provenance in the ledger.
- **EPSq read paths.** `/features/counts`, `/features` and `/meshes` return only the new
  version, through the shared `CURRENT` filter. `/features/:id` still returns a terminated
  version by id, with its termination date, which the history view will need.
- **citydb-tool export.** `export citygml` exports current versions only by default
  (`--validity valid`): 1 building. `-M all` exports both versions.
- **pg2b3dm.** Run on `citydb.geometry_data` as in Geodan's 3DCityDB guide, it tiled the 12
  terminated features next to the current ones. With
  `-q "feature_id in (select id from citydb.feature where termination_date is null)"`, or
  through a current-only view (`spikes/renderer/tiles.sql`), none were included.
- **Tiles go stale.** A materialized tiling view keeps the old version until it is
  refreshed, so tiles are a derived product that must be rebuilt after commits (ADR-0009).
