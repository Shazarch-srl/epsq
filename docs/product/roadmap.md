# Roadmap

The first public release is for GIS technicians and researchers who maintain an existing
city model. The [README](../../README.md) lists the capabilities available today. The
[Berlin Mitte tutorial](../tutorial/berlin-mitte.md) exercises the workflow from opening a
model through reviewing, committing and exporting an edit.

## Next release milestones

### R10 — Verifiable proposals from language models

Make natural-language searches and bulk proposals easy to verify in the editor and through
[MCP](../architecture/llm-tools.md). The editor shows the proposed values, the affected
features and their sources. A person reviews and commits each change set.

**Exit check.** Ask for the buildings without a function on a reproducible case and compare
the selection with a reference query. The proposal supplies a value only where a source
supports it, and each proposed value and source can be checked in review before commit.

### R11 — External validation and an ADE

Compare EPSq's geometry findings with val3dity on the same Berlin tile. Explain differences
by error code, starting with the fold tolerance. Separately, exercise an Application Domain
Extension (ADE) with a dataset and 3DCityDB tooling that supports it. The
[registry tests](../../apps/server/src/ade.db.test.ts) already exercise a registered test ADE.
The [registry reference](../architecture/schema-registry.md#known-limitations) describes the
limits of that coverage.

**Exit checks.** Record the results of both validators on the same input and explain their
differences. Import a real ADE dataset and demonstrate that EPSq can read and edit its
classes and the properties it adds to existing classes.

## Verification to complete

- **Independent onboarding.** A first-time user completes the [Berlin tutorial](../tutorial/berlin-mitte.md)
  from a clean stack using the written instructions. Every step reports done in
  `pnpm case:check`. The [case database test](../../apps/server/src/case-berlin-mitte.db.test.ts)
  exercises the assignment through the API.
- **Editor regression check.** Try search, selection, precise drawing, review and undo with
  the keyboard, in light and dark at 800 × 600 and 1440 × 900. Use the
  [UX checklist](../ux/guidelines.md#less-is-more--checklist-before-adding-ui) for accessibility
  and for slow and failing operations.

## Implemented milestones

| Milestone | Outcome                                                                                                                      | Reproducible reference                                                                                                                                                                                                  |
| --------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1        | Browse and search an existing 3DCityDB with its own roles, including read-only access.                                       | [Database access test](../../packages/db/src/access.db.test.ts) and [scale test](../../packages/db/src/scale.db.test.ts)                                                                                                |
| R2        | A reproducible onboarding case with a populated database, a survey and progress in the editor.                               | [Berlin case](../../cases/berlin-mitte/README.md)                                                                                                                                                                       |
| R3        | Draw to survey measurements, correct a roof, split and merge features and change their classes.                              | [Draw the annex](../tutorial/berlin-mitte.md#5-draw-the-annex-from-the-surveys-tape) and [editing decisions](../adr/README.md#geometry-and-feature-identity)                                                            |
| R4        | Review changes against the original and current values and trace committed versions to their sources.                        | [Choose between two drafts](../tutorial/berlin-mitte.md#4-decide-between-two-drafts)                                                                                                                                    |
| R5        | Locate defects in the 3D view, identify defects introduced by an edit and check local requirements.                          | [Validation](../architecture/validation.md) and [the court's existing defects](../tutorial/berlin-mitte.md#1-find-the-court)                                                                                            |
| R6        | Use terrain, imagery, vector layers and facade photos as references, and record a terrain source when it determines an edit. | [Terrain decision](../adr/0021-keep-a-dtm-as-a-reference-layer-beside-the-model.md) and [map and facade references](../adr/0022-keep-map-layers-and-facade-images-as-references.md)                                     |
| R7        | Check a commit from another client, then export and read back the model and its history.                                     | [External check](../tutorial/berlin-mitte.md#8-check-from-outside-epsq), [export](../tutorial/berlin-mitte.md#9-export-the-model-and-read-it-back) and [exchange checks](../architecture/data-reliability.md#read-back) |
| R8        | Place, move and remove doors and windows in a closed LoD 3 shell.                                                            | [Place openings](../tutorial/berlin-mitte.md#6-put-the-door-and-the-window-in-the-gable-end) and [ADR-0024](../adr/0024-openings-are-filling-surfaces-in-an-lod3-shell.md)                                              |
| R9        | Align a survey photo to a facade and commit it as a sourced CityGML texture.                                                 | [Apply the photo](../tutorial/berlin-mitte.md#7-lay-the-surveys-photo-on-the-gable-end) and [ADR-0025](../adr/0025-facade-photos-become-rectified-textures.md)                                                          |

The earlier M0–M4 milestones established the registry, the change ledger, LoD 1 and LoD 2
authoring, the Blender and MCP workflows, and editing beyond buildings.

## Work without a release assignment

- **Search and selection.** Search within a drawn area, expose computed volume as a filter
  in the editor, and improve the time it takes to load model-wide counts. Explore browsing
  nested features in the Model panel and showing mixed values in the selection inspector.
- **Drawing and display.** Explore keyboard entry of corner coordinates, direct manipulation
  of heights and drawing surface edges without triangulation seams.
- **Geometry coverage.** Read terrain already stored as CityGML TIN Relief and evaluate
  Relief authoring, road networks, linear features and implicit geometries against real
  datasets. Extend openings to roofs, non-rectangular shapes and existing LoD 3 models as
  cases require. Preserve textures through merges and allow textures on surfaces created in
  the same draft.
- **Imports and proposals.** Evaluate direct submission from Blender, mappings beyond building
  meshes and footprints, and applying a facade texture through MCP.
- **Database and schema coverage.** Evaluate support for schemas named differently from
  `citydb`, editing in geographic CRSs and richer unit entry. See the [compatibility cases](../architecture/compatibility.md)
  for tested models and current limits.

### Choose and verify a database connection

Give deployment administrators a guided choice between the stack's bundled database and
an existing 3DCityDB. The [deployment guide](../architecture/deployment.md#connecting-to-an-existing-3dcitydb)
describes the server configuration available today.

- Show the active connection and check a candidate connection before opening it. The
  read-only check covers authentication, 3DCityDB, PostGIS, the schema, database permissions
  and the project's profile. Report whether the target is unavailable, incompatible, read-only
  or ready for editing, with the reason.
- Keep credentials on the server and verify TLS for remote connections. Installing or
  upgrading the EPSq ledger on an existing database remains a separate administrator action.
- Start with one active connection per server. Warn about open drafts before switching.
  Keep drafts with their original database. Reload the registry, profile, access rights and
  editor state after a successful switch. Leave the existing connection usable if a check fails.

**Exit check.** Open the bundled database, then an existing 3DCityDB v5 with a reader role
and no EPSq ledger. The editor identifies both and explains the read-only mode. An
incompatible target and a failed login leave the working connection available. After the
ledger is installed, an identified person with the required grants can commit and trace a
change.

A future desktop client could reuse the connection checks. A project file could describe
the connection and restore view settings and references across machines. The
[reference layer decision](../adr/0026-remember-reference-layer-view-choices.md) describes
how the editor identifies database-backed references.
