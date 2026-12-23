# Roadmap

EPSq is for GIS technicians and researchers who maintain an existing city model. The
[README](../../README.md) lists the capabilities available today. The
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

Each value a model proposes says where its source states it, and the review and the
history of the committed version show that evidence with the value
([ADR-0035](../adr/0035-a-model-says-where-its-source-states-each-value.md)). The exit check
runs [as a test](../../apps/server/src/agent/r10-exit.db.test.ts) on the Berlin buildings,
making the calls a model makes. Still to do: the same check with a language model writing the
calls itself.

The tools grow toward a conversational agent that reads everything and writes only drafts
([ADR-0036](../adr/0036-the-agent-reads-everything-and-writes-only-drafts.md)). A model can
now take an overview, read the schema, count and sum up features by class or attribute
value, check completeness and geometry, and query the database read-only. It drafts with the
editor's creation, reshaping, class change and removal tools, grows one draft over several
requests and undoes its steps, and exports what a query finds as CSV or GeoJSON. The editor's
Assistant panel holds a conversation with it, its steps shown as they are taken, and the
model selects in the editor what it finds, such as the buildings whose geometry has
problems. It adds parts to a current building as the editor's part tool does, puts doors
and windows in a wall, in metres or from a photo attached in the Assistant, read on the wall
through its corners matched in the photo (ADR-0037), and moves, resizes or removes those a
wall or the draft has. The photo stays on the wall as a source of the draft, for the reviewer
to compare. A straight image on a wall is laid as its texture, or a texture taken off. Still to
do: straightening an attached photo into a texture, keeping a photo that a value was read from,
and MCP for the person's own clients.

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

### R12 — EPSq Desktop v0.1

EPSq is this application ([ADR-0034](../adr/0034-epsq-is-a-desktop-application-its-server-is-the-engine.md)),
for people without a server or Docker: local projects in a PostgreSQL on the workstation, connections
to a shared 3DCityDB, the Berlin Mitte example, backups, approvals under the person's name and an
optional language model. [How it is built](../../apps/desktop/README.md)

Version 0.1 is released for macOS on Apple silicon. Still to do:

- **Windows.** Try the installer on Windows 11 x64, from the guided PostgreSQL setup to a reopened
  project, and sign it with a Windows certificate.
- **Exit check.** Unassisted, on both platforms, a GIS technician installs EPSq, creates a local
  project, connects to an existing 3DCityDB (read-only without the ledger, then editable with it),
  and takes an edit from draft to commit. A failed login or an incompatible target leaves the open
  project usable. After a restart the model, its sources and the approver's name are there; a second
  client reads the commit. A backup restored as a new project has the model and its history.

## Verification to complete

- **Independent onboarding.** A first-time user completes the [Berlin tutorial](../tutorial/berlin-mitte.md)
  from a clean stack using the written instructions. Every step reports done in
  `pnpm case:check`. The [case database test](../../apps/server/src/case-berlin-mitte.db.test.ts)
  exercises the assignment through the API.
- **Editor regression check.** Try search, selection, precise drawing, review and undo with
  the keyboard, in light and dark at 800 × 600 and 1440 × 900. Use the
  [UX checklist](../ux/guidelines.md#less-is-more--checklist-before-adding-ui) for accessibility
  and for slow and failing operations.

## Priorities after R12

### R13 — More flexible drawing and editing

Review the tools together, starting with common tasks such as drawing a footprint, adding
a construction part and correcting a roof. Make selection, snapping, guides, dimensions,
preview and undo work consistently across tools. Bring SketchUp-style direct manipulation
into the 3D view where it helps, starting with adjusting heights and placing or moving
corners. Pair it with precise keyboard input for dimensions and corner coordinates. Combine
overlapping steps and controls where the tasks use the same interaction. Keep geometry
classified and valid by construction, following the [geometry decision](../adr/0006-constrained-geometry-kernel.md)
and the [UX guidelines](../ux/guidelines.md).

**Exit check.** Draw a measured footprint, add a part and adjust a roof on a reproducible
model. Verify snapping, typed dimensions and direct manipulation in the 3D view. Check that
the preview matches the geometry added to the draft, and that undo restores the prior shape.

### R14 — Import CityGML files in the editor

Start with CityGML 3.0 in its GML encoding (`.gml` and `.xml`). Inspect the file before
creating a draft and show the features to import, the CRS, identifier conflicts and any
content the importer cannot preserve. Preserve the supported classes, properties,
relationships and geometry, and record the file as a source. The draft goes through the
normal validation, review and human commit. Use the [existing loading workflow](../architecture/compatibility.md#how-a-model-is-checked)
as a reference and assess CityGML 1.0, 2.0 and ADE coverage against real datasets.

**Exit check.** Import a supported [OGC CityGML 3.0 example](../../cases/ogc-examples/README.md).
Review and commit its draft, then compare the accepted features and their provenance with
the input. Verify that a CRS mismatch, a conflicting identifier and unsupported content
are reported in review and cannot silently change existing data or drop content.

### R15 — Extend LoD 3 editing and review

Start the analysis during R11 with the [existing LoD 3 compatibility cases](../architecture/compatibility.md)
and the [opening workflow](../adr/0024-openings-are-filling-surfaces-in-an-lod3-shell.md).
Find which existing shells can be edited while preserving their detail, including models
with only LoD 3 and walls made of multiple polygons. Use real cases to prioritise further
operations, including roof and non-rectangular openings. Review how people select the
host surface, see which LoD they are editing, and inspect openings and validation findings.
Apply the shared drawing and editing interactions from R13 where the analysis finds gaps.

**Exit check.** Document supported edits and known limits against the cases. Demonstrate
an edit on an existing LoD 3 model with a valid shell, then export and read it back to
verify the openings and unaffected detail. Show why an edit that would lose detail is
blocked, before the person starts drawing.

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

- **Completeness profile in EPSq Desktop.** Choose a project's profile in its settings. Only the
  development server and the Berlin Mitte example have one today.
- **MCP from EPSq Desktop.** Let the person's own MCP clients reach the open project. The server
  answers only the shell today, so this needs a decision on how a client is allowed in.
- **Search and selection.** Search within a drawn area, expose computed volume as a filter
  in the editor, and improve the time it takes to load model-wide counts. Explore browsing
  nested features in the Model panel and showing mixed values in the selection inspector.
- **Display.** Draw surface edges without triangulation seams.
- **Geometry coverage.** Read terrain already stored as CityGML TIN Relief and evaluate
  Relief authoring, road networks, linear features and implicit geometries against real
  datasets. Preserve textures through merges and allow textures on surfaces created in the
  same draft.
- **Imports and proposals.** Evaluate direct submission from Blender, mappings beyond building
  meshes and footprints, and applying a facade texture through MCP.
- **Database and schema coverage.** Evaluate support for schemas named differently from
  `citydb`, editing in geographic CRSs and richer unit entry. See the [compatibility cases](../architecture/compatibility.md)
  for tested models and current limits.
