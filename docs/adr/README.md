# Architecture decision records

The status in each record describes the decision's approval. A proposed decision can
describe implemented behavior. See the [architecture overview](../architecture/overview.md)
for how the decisions fit together.

Use the [ADR template](0000-template.md) to record a new decision.

## Platform and tooling

| ADR                                                                    | Decision                                                                                     | Status                                                                                   |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [0005](0005-typescript-monorepo.md)                                    | TypeScript monorepo with pnpm, Biome and Vitest                                              | Accepted                                                                                 |
| [0009](0009-renderer.md)                                               | Choose the 3D renderer by spike                                                              | Accepted                                                                                 |
| [0011](0011-people-are-identified-by-a-trusted-proxy.md)               | Identify people through a trusted proxy header; a fixed person in development                | Superseded by [ADR-0034](0034-epsq-is-a-desktop-application-its-server-is-the-engine.md) |
| [0030](0030-run-editor-server-and-postgresql-on-the-workstation.md)    | Run the editor and the server on the workstation, beside a PostgreSQL EPSq guides into place | Accepted                                                                                 |
| [0031](0031-on-the-desktop-the-workstation-names-the-person.md)        | On the desktop, the workstation names the person                                             | Accepted                                                                                 |
| [0032](0032-package-the-desktop-as-one-bundle-per-process.md)          | Package EPSq Desktop as one bundle per process, built with electron-builder                  | Accepted                                                                                 |
| [0033](0033-ship-the-berlin-case-as-rows-for-a-local-project.md)       | Ship the Berlin case as rows for a local project                                             | Accepted                                                                                 |
| [0034](0034-epsq-is-a-desktop-application-its-server-is-the-engine.md) | Make EPSq a desktop application; its server is the engine inside it                          | Accepted                                                                                 |

## Database, schema and provenance

| ADR                                                        | Decision                                                                     | Status   |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------- | -------- |
| [0001](0001-3dcitydb-v5-is-the-system-of-record.md)        | 3DCityDB v5 is the system of record                                          | Accepted |
| [0002](0002-schema-as-data.md)                             | The CityGML schema is data, not code                                         | Accepted |
| [0003](0003-version-by-termination.md)                     | Version features by termination; never update in place or hard-delete        | Accepted |
| [0004](0004-provenance-ledger.md)                          | Keep a provenance ledger of change sets, operations, sources and findings    | Accepted |
| [0010](0010-commit-copies-the-feature-tree.md)             | A commit writes a full new version of each edited feature tree               | Accepted |
| [0038](0038-import-citygml-files-as-drafts.md)             | Import a CityGML file as a draft that says what it leaves out                | Proposed |
| [0012](0012-create-features-as-citydb-tool-writes-them.md) | Create features as a feature tree, stored the way citydb-tool stores imports | Proposed |
| [0013](0013-completeness-profiles-are-project-files.md)    | Keep the completeness profile in a project file the server checks at start   | Proposed |

## Geometry and feature identity

| ADR                                                                | Decision                                                                                  | Status   |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | -------- |
| [0006](0006-constrained-geometry-kernel.md)                        | Use a constrained geometry kernel, not a general modeller                                 | Accepted |
| [0017](0017-the-tool-declares-which-surfaces-continue.md)          | Reshape a feature as a new version of its tree; the tool declares which surfaces continue | Accepted |
| [0018](0018-split-and-merge-the-person-declares-what-continues.md) | Split and merge buildings and parts; the person declares which one continues              | Accepted |
| [0019](0019-groups-reference-members-by-objectid.md)               | Group features as CityObjectGroups that reference their members by objectid               | Accepted |
| [0020](0020-model-building-parts-with-classified-contacts.md)      | Model building parts with classified contacts                                             | Proposed |
| [0024](0024-openings-are-filling-surfaces-in-an-lod3-shell.md)     | Model openings as filling surfaces in an LoD 3 shell beside LoD 2                         | Proposed |
| [0027](0027-edit-every-construction-not-only-buildings.md)         | Edit every construction, not only buildings                                               | Proposed |
| [0028](0028-change-the-class-of-a-construction.md)                 | Change the class of a construction; a new feature takes its place                         | Proposed |
| [0029](0029-a-redrawn-lod-2-ends-the-lower-lods.md)                | A redrawn LoD 2 ends the lower LoDs of what it redraws                                    | Accepted |

## Imports, export and model clients

| ADR                                                                              | Decision                                                                | Status                                                                                                           |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [0007](0007-llm-tools-propose-humans-commit.md)                                  | LLM tools act only through domain operations; humans commit             | Accepted. Tool set and reading revised by [ADR-0036](0036-the-agent-reads-everything-and-writes-only-drafts.md). |
| [0008](0008-blender-is-a-source.md)                                              | Blender is a data source, not an authority                              | Accepted                                                                                                         |
| [0014](0014-mcp-endpoint-models-work-for-a-person.md)                            | Serve MCP from the API server; a model works for the identified person  | Proposed                                                                                                         |
| [0015](0015-versioning-export-renames-past-versions.md)                          | Export history as CityGML 3.0 Versioning, renaming past versions        | Proposed. Part export revised by [ADR-0023](0023-export-each-version-on-its-own-and-read-it-back.md).            |
| [0023](0023-export-each-version-on-its-own-and-read-it-back.md)                  | Export each Version on its own, and prove the export by reading it back | Proposed                                                                                                         |
| [0035](0035-a-model-says-where-its-source-states-each-value.md)                  | A model says where its source states each value it proposes             | Proposed                                                                                                         |
| [0036](0036-the-agent-reads-everything-and-writes-only-drafts.md)                | The agent reads everything and writes only drafts                       | Proposed                                                                                                         |
| [0037](0037-a-model-places-openings-from-a-photo-through-matched-wall-points.md) | A model places openings from a photo through matched wall points        | Proposed                                                                                                         |

## Editor presentation and references

| ADR                                                              | Decision                                                         | Status   |
| ---------------------------------------------------------------- | ---------------------------------------------------------------- | -------- |
| [0016](0016-present-classes-through-a-presentation-layer.md)     | Present CityGML modules and classes through a presentation layer | Proposed |
| [0021](0021-keep-a-dtm-as-a-reference-layer-beside-the-model.md) | Keep a DTM as a reference layer beside the model                 | Proposed |
| [0022](0022-keep-map-layers-and-facade-images-as-references.md)  | Keep map layers and facade images as references beside the model | Proposed |
| [0025](0025-facade-photos-become-rectified-textures.md)          | Make a facade photo a rectified texture of the wall's plane      | Accepted |
| [0026](0026-remember-reference-layer-view-choices.md)            | Remember reference layer view choices in the browser             | Proposed |
