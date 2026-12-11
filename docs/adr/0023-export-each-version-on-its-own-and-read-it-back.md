# ADR-0023: Export each Version on its own, and prove the export by reading it back

- Status: Proposed
- Date: 2026-12-08

## Context

Roadmap R7 asks that another client reads what EPSq writes, and that a CityGML export, read
back, shows a modified part with the right geometry in each past version.

ADR-0015 builds the CityGML 3.0 Versioning export from one citydb-tool 1.4.1 export of every
version (`--validity=all`). On the Berlin case, after the survey's roof correction, that export
writes the court's part `DEBE3DHRvSUoxIfN` once, in the version with the new gable. The court's
earlier version references it with `xlink:href`, so it shows the gable too (checked on
2026-12-08). ADR-0015 noted this flaw.

Further facts, checked on a copy of the case database on 2026-12-08:

- `export citygml --validity-at=<t>` writes the versions valid at `t`, each with its own parts:
  21 roof surfaces in the court's part before the commit, 20 after.
- citydb-tool tests validity on every feature of a tree, parts included.
- A filtered export left a `vers:Transaction` with no feature in it, for a feature the filter
  left out. `import citygml` fails on it with a NullPointerException.
- citydb-tool imports a Versioning file's feature versions and ignores Versions and
  VersionTransitions; 3DCityDB v5 has no tables for them.
  - Top-level features keep `creationDate` and `terminationDate` from the file.
  - Parts get the import time as creation date and no termination date.
  - `objectid` is the `gml:id`, so a past version comes back as `objectid_tN`.
  - `gml:identifier` goes to the `identifier` column.
- citydb-tool also exports and imports CityJSON. CityJSON 2.0 has no versioning.
- citydb-tool reads its connection from `CITYDB_HOST`, `CITYDB_NAME`, `CITYDB_USERNAME` and
  `CITYDB_PASSWORD`, so a script need not put the password on a command line.

## Decision

1. **One export per Version.** The Versioning export joins citydb-tool exports, one per
   Version:
   - the imported data: what is valid just before the first commit;
   - each commit: what is valid at its time and was created since the previous Version;
   - what was created after the last commit and is valid now.

   `@epsq/core` `toVersioning` takes these exports in that order. Each version of a feature
   is therefore written with its own parts. ADR-0015's ids, Versions and transitions stay.

2. **Identity survives a read back.** Every feature whose `gml:id` gets a version suffix, parts
   included, carries `gml:identifier codeSpace="urn:epsq:objectid"` with its objectid. A
   reference from one feature to another goes to the version valid when the export was made.
3. **No empty transactions.** A transaction whose features the export left out is left out.
4. **Read back to prove it.** `packages/db/scripts/exchange.sh` runs the exchange for a
   compose stack and says where it differs:
   - It exports the history as Versioning CityGML and the current model as CityJSON, with the
     citydb-tool image the case already uses.
   - It imports each file into a new, empty 3DCityDB on the same server.
   - It compares each database with the source, fact by fact (`fingerprint.sql`): for every
     top-level version, its identity, lifespan, classes, properties and geometry.
   - Ids, row order, parts' lifespans and the columns citydb-tool fills on import are left
     out: they are the database's, not the model's.
5. **Every editing function is in it.** `apps/server/scripts/exchange-edits.ts` commits each
   domain operation through the editing API, as the editor sends it, into a new, empty
   3DCityDB. `exchange.sh --edits` runs it there and checks that database. A new operation
   joins that script in the change that adds it.

## Consequences

- A past version's parts are its own in the file and after a read back: the case's part shows
  its stepped roof in the court's first version and the gable in the second.
- An export takes one citydb-tool run per Version. For many commits, export a selection
  (`exchange.sh … <objectid>…`) or the current model only.
- A client that reads a re-imported database by validity at a time sees past parts as current:
  citydb-tool gives them no termination date. Reading a version through its tree, as EPSq
  does (ADR-0010), is right. (citydb-tool 2.0.0 gives parts their feature's lifespan on import,
  checked on 2026-12-11.)
- The ledger (people, sources, models) still leaves as PROV-JSON (`/prov`), not in the file.
- Each check needs scratch databases on the server, made with 3DCityDB's own `create-db.sql`
  and dropped afterwards.
- ADR-0015's flaw on parts is resolved; its text-based post-processing and its dependence on
  citydb-tool's layout remain.
- The read back imports the history without its transitions: citydb-tool 1.4.1 fails on
  `insert` and `delete` ones; 2.0.0 does too (checked on 2026-12-11). `history.gml` keeps
  them, as the standard has them.
- CityJSON loses facts that CityGML keeps (external references, terrain intersection curves,
  unit URNs, a height's `highestRoofEdge`, vertices off the 1 mm grid). The check lists them
  without failing; `docs/architecture/data-reliability.md` keeps the list.
- The first run found a writing bug, fixed with this ADR: a data type's part that the mapping
  gives a type and no join (`targetResource` of an external reference) belongs in its owner's
  row. EPSq wrote it as a nested row, which citydb-tool neither exports nor writes.
