# ADR-0010: A commit writes a full new version of each edited feature tree

- Status: Accepted (2026-12-03; option chosen by the maintainer when M1 started)
- Date: 2026-12-03

## Context

ADR-0003 says a modification commits a new FEATURE row with the same `objectid` and
terminates the previous one. It does not say how much is copied. In 3DCityDB v5 a top-level
feature is a tree of rows:

- FEATURE rows for the feature and the features it _contains_ (`property.val_relation_type =
  1`), e.g. a Building and its WallSurface/RoofSurface/GroundSurface;
- PROPERTY rows, nested through `parent_id`, that reference geometry (`val_geometry_id`),
  appearances (`val_appearance_id`), addresses (`val_address_id`) and other features
  (`val_feature_id`);
- GEOMETRY_DATA rows owned through `feature_id`;
- APPEARANCE rows owned through `feature_id`, linked to SURFACE_DATA, which is mapped onto
  geometries by SURFACE_DATA_MAPPING (keyed by `geometry_data_id`).

Two options were considered:

- **(a) Copy the tree.** Every FEATURE row of the edited top-level tree gets a new version,
  with its properties, geometries and appearances; the old rows are terminated. This is what
  citydb-tool does with `import -m terminate` (verified in ADR-0003: 12 new rows for a
  building with 11 surfaces).
- **(b) Copy only the changed rows.** Less storage, but the new row's properties would point to
  GEOMETRY_DATA rows whose `feature_id` is the terminated row, and child features would be
  contained by two parents. Exporters that follow `feature_id` would lose geometry.

The CityGML 3.0 Versioning module (OGC 20-010, Versioning) describes versions of whole
features; it does not require (b).

## Decision

Option (a). Committing a change set, in one transaction (`@gromatica/db` `writeCommit`):

1. finds and locks the current top-level feature of every edited feature (walking up
   `contains`);
2. copies each tree: FEATURE (new ids from `citydb.feature_seq`, same `objectid`), PROPERTY
   (remapping `feature_id`, `parent_id` and every reference that points inside the copy),
   GEOMETRY_DATA, APPEARANCE and APPEAR_TO_SURFACE_DATA, plus a SURFACE_DATA_MAPPING row for
   each copied geometry. SURFACE_DATA, TEX_IMAGE, ADDRESS and IMPLICIT_GEOMETRY rows are shared,
   not copied: they are not owned by one feature version;
3. sets the new rows' provenance columns from the change set (data-reliability.md);
4. applies the change set's edits to the new rows only;
5. sets `termination_date` on the old rows and nothing else;
6. records one `groma.feature_change` per copied feature (`modify`) and marks the change set
   committed.

Rows written in step 2 belong to the uncommitted version, so step 4 may replace their
property rows: ADR-0003 forbids changing _committed_ rows, not building a new one.

## Consequences

- Every version is complete on its own; citydb-tool exports either version correctly.
  Verified on 2026-12-03 with citydb-tool 1.4.1 on a building edited twice in Gromatica: the
  default export (`--validity valid`) writes the Gromatica version with all 11 boundary surfaces
  and a `lod2Solid` whose 11 `xlink:href`s all resolve; `--validity invalid` writes the two
  earlier versions, each with its `terminationDate`.
- A commit of 500 LoD2 buildings (6,000 features with their boundary surfaces) takes about
  1.5 s on the dev stack (`apps/server/src/m1-exit.db.test.ts`).
- Storage grows with the whole tree per edit, not with the edited value. Acceptable until the
  archival strategy (ADR-0003) is decided.
- References _into_ a copied tree from other features (`relates`, e.g. group members) keep
  pointing at the terminated row. Read paths that follow such references must resolve them by
  `objectid` to the current version. Listed as a follow-up; the dev data has none.
- Two commits touching the same feature at once cannot both win: step 1 locks the current
  rows (`for update`) and the second commit then finds them terminated and fails, asking for
  revalidation. Conflicts _before_ commit, between concurrent drafts, are reported by
  validation as warnings (`concurrency.*`, docs/architecture/validation.md, 2026-12-04).
