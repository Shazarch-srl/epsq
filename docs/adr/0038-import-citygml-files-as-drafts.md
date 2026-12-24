# ADR-0038: Import a CityGML file as a draft that says what it leaves out

- Status: Proposed
- Date: 2026-12-23
- Builds on [ADR-0004](0004-provenance-ledger.md) (change sets with sources), [ADR-0012](0012-create-features-as-citydb-tool-writes-them.md)
  (creations recorded as trees) and [ADR-0036](0036-the-agent-reads-everything-and-writes-only-drafts.md)

## Context

CityGML files get into a 3DCityDB with citydb-tool: outside EPSq, without a change set, a
source or a review, and stored in the database's CRS whatever the file's. That suits loading a
city once. It does not suit the buildings a colleague or a supplier delivers later, which
someone has to check before they join the model.

A file can hold more than EPSq writes: addresses, appearances, curves, the classes of an ADE
the database does not know. An importer that skips them silently loses data; one that refuses
the whole file is of no use with real files, which nearly all hold some.

## Decision

- **EPSq reads the file itself.** `@epsq/citygml` reads CityGML 3.0 in its GML encoding (OGC
  21-006r2) into feature trees and property values. Classes, properties and data types come from
  the registry (ADR-0002), by the namespaces the database registers. The package does no I/O and
  uses `sax` as its XML parser. _Alternative_: running citydb-tool into a scratch schema, which
  needs Java, a second database and a way to say what was lost.
- **A file becomes ordinary operations.** Each top-level feature is a `create-feature` with the
  file's identifiers and coordinates, and its attributes are `set-property` operations. The file,
  with its checksum, is the change set's source. Validation, review, commit and undo are those of
  any draft. A feature tree may name features it does not contain (`references`: a storey's rooms).
- **What is left out is recorded and reviewed.** The reader lists everything it does not keep, or
  keeps in another form, with the reason. Each creation records its list, and the rule
  `provenance.import-left-out` turns the lists into warnings in the review. A geometry with a part
  that cannot be read is left out whole; a polygon with an open or degenerate outline is left out
  alone.
- **An import only adds.** A feature is refused when the model has a current feature with its
  identifier or that of a feature inside it. Updating existing features from a file is another
  decision.
- **The CRS has to match.** Both names are compared by EPSG code, the plan's and the heights'
  apart when they are compound. A different CRS is refused, since reprojecting solids can break
  their planes. When the file names none that EPSq recognizes (`urn:adv:crs:…`), a person states
  that its coordinates are in the database CRS, and the draft records what the file said and
  that it was confirmed. Coordinates are taken in the order the file gives them, as citydb-tool does.
- **One import is what a person can review:** up to 500 top-level features and 200 MB. Whole
  cities still go through citydb-tool.

## Consequences

- Delivered buildings join the model with a source and a review, and none of their content is
  dropped without a word.
- Defects of the file arrive with it and block the commit until someone corrects or accepts them.
  The OGC's FZK-Haus brings 3,407, nearly all triangles under a millimetre, of five kinds: findings
  of one kind are accepted together, with one reason
  ([Validation](../architecture/validation.md#finding-lifecycle)).
- CityGML 1.0 and 2.0 are refused with their version. They need their own mapping to the 3.0
  model ([what real files need](../architecture/compatibility.md#what-importing-in-the-editor-needs)).
- Addresses and appearances are the first content to add to the reader.
