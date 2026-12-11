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

## Operation journal and undo

Undo inside a draft appends the operations that restore the previous draft state. Redo
appends the original operation again. The journal keeps the edit and its compensation so
the draft can be replayed and reviewed.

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

These columns stay in the database: citydb-tool's CityGML 3.0 export writes `creationDate`
but not `lineage`, `reasonForUpdate` or `updatingPerson` (checked with 1.4.1 on the M2 exit
block, 2026-12-04, and with 2.0.0 on every editing function, 2026-12-11). Provenance leaves
EPSq with the ledger's PROV export.

### Remove a feature from the current model

Select one current top-level feature and choose **Remove from model…** at the bottom of the
Inspector or in the command bar. Confirm with **Propose removal**. Review or undo the
proposal in the **Change set** panel. Commit ends the selected feature's current version
and the versions of everything it contains. If a surviving feature still refers to any of
them, EPSq names the owner of the reference and the change set stays open. After commit,
the removal entry opens the ended version and its history.

## Before and after

The editor shows these details during review and in feature history.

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

History leaves EPSq as CityGML 3.0 Versioning too (OGC 20-010, Versioning; ADR-0015,
ADR-0023). `pnpm exchange` (the dev stack) or `pnpm case:export` (the case's) makes it with
citydb-tool, one export per Version, and reads it back:

```bash
pnpm exchange                    # the whole database
pnpm exchange DEBE01YYK000019h   # only these features, with their history
pnpm exchange --edits            # every editing function, committed into a new database
```

- Imported data is the first `vers:Version`, exported as it was just before the first commit.
  Each committed change set adds a Version, exported at its commit time: the top-level
  feature versions current after it, each with its own parts. A `vers:VersionTransition`
  leads to it from the previous Version: `historicalSuccession`, reason = intent, one
  transaction per feature it changed.
- The current version keeps `gml:id` = objectid. A terminated one becomes `objectid_tN`, with
  its parts, and every feature renamed keeps its objectid as `gml:identifier`.
- The files go to `.cache/exchange/<stack>/`: `history.gml` (Versioning), `current.json`
  (CityJSON 2.0, current versions only).

## Read back

`exchange.sh` imports each file into a new, empty 3DCityDB on the same server and compares it
with the source, fact by fact (`packages/db/scripts/fingerprint.sql`): for every top-level
version, its identity, lifespan, classes, properties and geometry (polygons in any order, to
0.1 mm). It lists what differs by property and exits 1 if the history does. Checked on
2026-12-08:

- Berlin's tile after the case's commits: 765 versions and 95,625 facts read back the same,
  in 43 s.
- Every editing function (`apps/server/scripts/exchange-edits.ts`), openings placed, moved
  and removed included: 17 versions and 412 facts read back the same. On 2026-12-09, with
  surface classes, parts of a building and a building recorded as another construction
  (ADR-0028): 21 versions and 567 facts read back the same.
- On 2026-12-11, with 3DCityDB 5.2.0 and citydb-tool 2.0.0: every editing function, 21
  versions and 567 facts, and Berlin's tile as loaded, 763 versions and 95,271 facts, read back
  the same; CityJSON lost what is listed below.
- citydb-tool cannot import an `insert` or a `delete` transaction (it expects an old and a
  new feature; 1.4.1, and 2.0.0 again on 2026-12-11), and 3DCityDB keeps no transitions: the
  read back leaves them out of the file it imports. Parts read back take their feature's
  lifespan with 2.0.0; 1.4.1 gave them the import time as creation date and no termination.
- CityJSON keeps less, and the check lists it without failing: external references and
  terrain intersection curves are dropped; a measure's unit comes back as `m` where the
  source had a URN (`urn:adv:uom:m`); a date attribute comes back as a timestamp;
  `highestRoofEdge` comes back as `topOfConstruction`; and vertices on a 1 mm grid, some
  truncated rather than rounded, so about one surface in a hundred moves by 1 mm. Openings
  (ADR-0024) are written as `Window` and `Door` semantic surfaces of the LoD 3 solid, but citydb-tool
  reads them back without the openings and with the LoD 3 surfaces turned into a second set
  of LoD 2 ones; the LoD 3 solid stays. A texture on such a wall, the Berlin case's photo of
  its gable end, comes back as an empty appearance of the building part.

The first run found that EPSq wrote an external reference's `targetResource` as a nested row,
which citydb-tool does not read. 3DCityDB's mapping keeps a data type's part that has a type
and no `join` in its owner's row (`val_uri` here); the registry now says so
(`PropertyDef.inline`), and EPSq writes and reads such parts there.

## Import and bulk loads

Data loaded with citydb-tool outside EPSq has no EPSq ledger entries. Subsequent edits made
through EPSq add their own change sets and sources.

## Open questions

- Archival strategy for terminated versions in very large models.
