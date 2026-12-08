# Data reliability and provenance

Large, multi-source, multi-year city models fail quietly: values without sources, overwritten
history, errors nobody remembers accepting. EPSq treats this as a core feature.

## Questions EPSq must always be able to answer

For any feature, property value or geometry:

1. **What was it before?** → previous FEATURE versions (terminated rows, ADR-0003).
2. **Who changed it, and when?** → `epsq.change_set` author and committer, `epsq.agent`.
3. **Why?** → change-set `intent`; per-row `reason_for_update`.
4. **Based on what?** → `epsq.source` linked to the change set (dataset, survey, import,
   derived, manual, llm) with URI, licence, CRS, capture date, accuracy, checksum.
5. **How?** → the ordered `epsq.operation` journal with parameters, replayable.
6. **Was an LLM involved?** → agents of kind `llm` with provider, model id and instruction.
7. **What is known to be wrong or incomplete?** → `epsq.finding`, with open / resolved /
   waived status, waiver reason and who waived it.

## Model (W3C PROV terms in brackets)

| Table                        | Role                                                              |
| ---------------------------- | ----------------------------------------------------------------- |
| `epsq.agent` [Agent]         | person, software, or llm (provider + model id required for llm)   |
| `epsq.source` [Entity]       | an input: dataset, survey, import package, derived product, …     |
| `epsq.change_set` [Activity] | a unit of intent: draft → validated → committed / rejected        |
| `epsq.operation`             | append-only journal of domain operations in a change set          |
| `epsq.change_set_source`     | which sources a change set used [used]                            |
| `epsq.feature_change`        | which FEATURE versions a change set produced [wasGeneratedBy]     |
| `epsq.feature_lineage`       | which features a split piece or merge came from [wasDerivedFrom]  |
| `epsq.finding`               | validation results and their lifecycle                            |
| `epsq.terrain`               | DTM reference layers beside the model, retired not deleted        |
| `epsq.map_layer`             | map services and vector files over the model, retired not deleted |
| `epsq.map_feature`           | a vector layer's features, copied from its file                   |
| `epsq.facade_image`          | images laid on a surface by matched points, retired not deleted   |

The migration lives in `packages/db/migrations/0001_ledger.sql`. Invariants enforced by the
database itself:

- operations and feature changes are append-only;
- operations can only be appended to draft change sets;
- committed and rejected change sets are frozen; status transitions are whitelisted;
- a committed change set has a committer and a commit time;
- a waived finding has a reason and a person who waived it.
- a terrain layer is added by a person, retired once, and never deleted (ADR-0021,
  `0006_terrain.sql`).

Each invariant is covered by `packages/db/src/ledger.test.ts`, which runs in `pnpm check`.

## What EPSq writes into 3DCityDB on commit

For each new FEATURE row:

| Column                               | Value                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------ |
| `lineage`                            | `epsq:change_set:<uuid>` (machine-readable link to the ledger; `groma:` before 2026-12-07) |
| `reason_for_update`                  | the change-set intent                                                                      |
| `updating_person`                    | the committer's name                                                                       |
| `last_modification_date`             | commit time                                                                                |
| `creation_date` / `termination_date` | database time of the version (previous row terminated)                                     |

Features a change set creates (ADR-0012) get the same columns and a `create` row in
`epsq.feature_change`; they have no previous row.
A reshape (ADR-0017) records `modify` for the feature and what continues, `terminate` (no new
row) for contained features its tool left out, and `create` for new ones.
A split (ADR-0018) records the continuing feature as a reshape and its pieces as `create`, each
with a `epsq.feature_lineage` row naming the feature it was cut from (migration
`0004_feature_lineage.sql`). Pieces are inserted under the same parent by the same property,
and inherit its attributes as the change set leaves them, except geometry, appearances,
addresses, feature references and the properties the tool keeps back (`core:externalReference`).
A merge (ADR-0018) records the continuing feature as a reshape and the others as `terminate`
(no new row; they must share its class and parent), with a `epsq.feature_lineage` row for
each naming it as merged into the continuing feature.

This keeps provenance visible to any 3DCityDB tool, even without EPSq. When EPSq
terminates the previous row it sets only `termination_date`, so that row keeps its own
provenance. citydb-tool's terminate mode instead overwrites `reason_for_update` and
`updating_person` on the old row (ADR-0003, verification), so the ledger, not these
columns, is the record of history.

These columns stay in the database: citydb-tool 1.4.1's CityGML 3.0 export writes
`creationDate` but not `lineage`, `reasonForUpdate` or `updatingPerson` (checked on the M2
exit block, 2026-12-04). Provenance leaves EPSq with the ledger's PROV export.

## Before and after

The answers to the first questions are shown where they are needed (roadmap R4):

- **In a change set's review** (`GET /change-sets/:id/comparison`, the Change set panel):
  for each existing feature it changes and each property it sets, the values when the change
  set was opened, the proposal and, when another commit changed the feature since, the values
  now with that commit's intent, committer and date: committing replaces them (ADR-0010). The
  version "when opened" is the one whose lifespan holds the change set's `created_at`. Who
  proposed the operations, when not only the person reviewing, is named: a colleague, or a
  model with the person it worked for and their words. Once committed or discarded, a change
  set is history and is not compared with what came after.
- **In a feature's history** (`GET /history`, the History section): each version lists what
  it changed from the one before, property by property, with its sources (kind and capture
  date), committer and proposers.

Values are compared as the inspector reads them (`changedProperties` in `@epsq/core`): row
and geometry ids, which every commit's copy renews, do not count, and a referenced feature
is its objectid. A new shape is told by the operation that made it, not by comparing
geometry. The shapes are shown side by side in the 3D view instead: "Show the shape before
the change" (Y) outlines the features a draft or the tool under way replaces (a roof
correction, a split, a merge) over their proposed shape, and opening an earlier version from
the History section outlines that version's shape (`GET /meshes?version=<id>`) over the
current one. A terminated version's rows still reference the surfaces and parts it was made
of, so its tree reads without the current-version filter.

## PROV export

`GET /prov?changeSet=<id>` or `?objectid=<objectid>` (and "Download its provenance" in the
editor's History tab) answers W3C PROV-JSON (PROV-DM; PROV-JSON, W3C Member Submission
2013-04-30) for committed change sets (`packages/core/src/prov.ts`):

- a change set is a `prov:Activity` (label = intent, start = opened, end = committed),
  associated with its author, committer and any other agent that appended operations;
- each FEATURE row it writes is an entity (`citydb:<row id>`) `wasGeneratedBy` it, a
  `prov:Revision` (`wasDerivedFrom`) of the row it replaces, which `wasInvalidatedBy` it;
  a piece split off a feature `wasDerivedFrom` that feature's replaced row, and a merge's
  continuing row `wasDerivedFrom` each merged feature's last row (ADR-0018);
- its sources are entities it `used` (with kind, location and checksum);
- people are `prov:Person`, software and models `prov:SoftwareAgent` (with provider and model
  id); a model `actedOnBehalfOf` the person whose instruction it followed (ADR-0014).

## Versioning export

History leaves EPSq as CityGML 3.0 Versioning too (OGC 20-010, Versioning; ADR-0015).
Export every version with citydb-tool, then add the Versions from the ledger:

```bash
citydb export citygml --validity=all -o all.gml …
pnpm --filter @epsq/db versioning all.gml versioned.gml   # PG* variables name the database
```

- Imported data is the first `vers:Version`. Each committed change set adds a Version, with the
  top-level feature versions current after it, and a `vers:VersionTransition` from the previous
  Version: `historicalSuccession`, reason = intent, one transaction per feature it changed.
- The current version keeps `gml:id` = objectid. A terminated one becomes `objectid_tN`, with
  its parts. All versions share `gml:identifier` = objectid.

## Import and bulk loads

Data loaded with citydb-tool outside EPSq has no ledger entries. On first open, EPSq offers
to register a **baseline**: one `source` describing the dataset and one committed change set
"Baseline import" referencing all current features, so history starts from a known point.

## Open questions

- Archival strategy for terminated versions in very large models.
