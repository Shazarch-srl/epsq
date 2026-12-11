# ADR-0015: Export history as CityGML 3.0 Versioning, renaming past versions

- Status: Proposed; its export of parts is revised by ADR-0023
- Date: 2026-12-04

## Context

The CityGML 3.0 Versioning module (OGC 20-010, Versioning) exchanges history: a
`vers:Version` lists feature versions, and a `vers:VersionTransition` leads from one Version to
the next through `vers:Transaction`s (`insert`, `delete`, `replace`). In the GML encoding
(OGC 21-006r2, Versioning), Versions and transitions are `core:versionMember` and
`core:versionTransitionMember` of the CityModel. They point at feature versions with XLinks,
so each version needs a `gml:id` of its own. All versions of a feature share its
`gml:identifier`. The id suffixes in the annex (`B1020_t1`) are examples, not a rule.

EPSq already keeps every version (ADR-0003, ADR-0010), and the ledger says what each
committed change set replaced, created and terminated (ADR-0004). citydb-tool 1.4.1 exports
every version with `export citygml --validity=all`, and the output has two problems:

- It writes every version of a feature with the same `gml:id`, including the ids of its parts
  and geometries. The GML is invalid, and an XLink cannot pick a version.
- It writes a part once, in the first version that has it. Later versions reference that part
  with `xlink:href` (verified on the dev database: an edited building's 11 boundary surfaces
  are written once and referenced by the other two versions).

Only top-level features carry `core:creationDate` and `core:terminationDate`.

## Decision

EPSq post-processes citydb-tool's export (`@epsq/core` `toVersioning`; since ADR-0023 one
export per Version, joined by `pnpm exchange`):

- **Ids.**
  - The current version of a feature keeps `gml:id` = objectid, as in a normal export.
  - A terminated version becomes `objectid_tN`, where N is its rank in creation order.
  - Every id defined inside that version's `cityObjectMember` (parts, geometries) takes the
    same suffix, and so do the version's own references to them.
  - A reference to a part written by another version follows the part to its new id.
  - Every version gets `gml:identifier codeSpace="urn:epsq:objectid"` with the objectid.
  - A block is matched to its FEATURE row by objectid, creation date and termination date.
- **Versions.**
  - One `vers:Version` holds the imported data: the top-level versions valid just before the
    first commit.
  - Each committed change set adds a `vers:Version` (`version-<change set id>`, creation date =
    commit time) holding the top-level versions valid just after the commit.
- **Transitions.** Each change set adds a `vers:VersionTransition`
  (`transition-<change set id>`) from the previous Version:
  - type `historicalSuccession`, `clonePredecessor` false, reason = the change set's intent;
  - one transaction per top-level `feature_change`: replace (old and new), insert (new only)
    or delete (old only). Parts change with their feature.
- **Scope.** Only versions present in the export are referenced, so a filtered export stays
  self-consistent.
- **Schema.** The `vers` namespace and `versioning.xsd` are declared on the CityModel.

## Consequences

- Exchange partners get history in the standard's own terms. The ledger's people, sources and
  models go separately, as PROV-JSON (`/prov`).
- The current state keeps the ids of a normal export, so references from other datasets to
  current features still resolve.
- A past version's id depends on how many versions came before it. That number never changes
  for a version, because versions are only ever added.
- When a version references a part written by an earlier version, it gets that part's content,
  as citydb-tool wrote it. A part edited in a later commit therefore shows its first content in
  every version. If that matters, citydb-tool needs to write each version's parts, or EPSq
  needs to write the CityGML itself.
- The post-processing reads the export as text: it relies on citydb-tool's layout (one
  top-level feature per `cityObjectMember`, lifespan dates before the parts). Check it again
  when upgrading citydb-tool. The test runs on that layout, and the dev export (5,789 features,
  6 Versions) has no duplicate ids and no unresolved references.
  Checked again on 2026-12-11 with citydb-tool 2.0.0 on 3DCityDB 5.2.0: the same layout, except
  that a part whose lifespan differs from its feature's now carries its own dates, after the
  feature's (data imported by 1.4.1, whose parts got the import time). The test has such a
  part. Every editing function (21 versions) and the Berlin tile as loaded (763 versions)
  read back the same.
