# ADR-0020: Model building parts with classified contacts

- Status: Proposed
- Date: 2026-12-07

## Context

CityGML 3.0 models a physical or functional subdivision of a building as contained
`BuildingPart` features through `Building.buildingPart`. The construction module reserves
`InteriorWallSurface` for a surface seen from inside a construction, such as a room wall.
A `ClosureSurface` is a virtual boundary used to close a volume. The existing split tool
already uses closures where a cut creates a virtual division within one building (ADR-0018).
Coincident geometry alone provides no evidence about physical walls or interior spaces.
[OGC 20-010 §§6.4.5, 7.17, 8.15.1.13, 8.15.1.18 and 8.17.1.3](https://docs.ogc.org/is/20-010/20-010.html).

## Decision

- Author a new multipart LoD 2 building as one `create-feature` operation. The parent
  contains the parts, and each part has its own closed, classified shell. EPSq derives the
  parent envelope from the parts. CityGML permits geometry sharing across touching volumes
  as an option. EPSq builds each part's oriented shell using its own thematic surfaces.
  [OGC 20-010 §§6.3.1 and 7.17](https://docs.ogc.org/is/20-010/20-010.html).
- Record an extension as `add-building-parts`, with the observed parent version, the new
  parts, the author's contact choice and the prepared result. The server verifies the
  result when appending and at commit. A building initially modeled as a single LoD 2
  shell keeps its object ID and attributes. A new first part takes ownership of that shell
  and the surviving boundary features on the copied version. Existing contained parts
  continue with their IDs. The commit writes the changes with the source and provenance
  in one transaction (ADR-0010 and ADR-0017).
  [3DCityDB v5 Feature module](https://docs.3dcitydb.org/latest/3dcitydb/feature-module/).
- An existing `core:lod2TerrainIntersectionCurve` follows the single envelope to the first
  part. Its coordinates and geometry metadata are copied as stored. The curve describes
  the terrain contact of that original volume. The operation authoring the additional parts
  leaves their optional intersection curves unspecified. An existing multipart building with
  geometry on the parent still needs a tool that can update the geometry of the whole building.
  [OGC 20-010 §§6.4.6 and 8.17.1.7](https://docs.ogc.org/is/20-010/20-010.html).
- When the author declares the contacts virtual, classify the positive-area, vertical
  contact as `ClosureSurface` on both parts, and keep the exposed portions as
  `WallSurface`. The exposed remainder keeps the wall's object ID when it exists.
  The new closure has its own object ID. A whole wall replaced by a closure ends with its
  old version. Contact between distinct buildings is outside this operation.
- Authoring covers adjoining floor-based volumes with closed LoD 2 boundaries. It
  rejects overlapping footprints over a shared height range, contact only along an edge
  or a point, and extensions that require reworking the parent envelope of an existing
  multipart building. For virtual divisions EPSq also refuses complex contact faces
  or changes to surfaces with recorded detail that the operation cannot preserve.

## Consequences

The inspector checks the selected building before asking for a footprint or change set.
It lists geometries that prevent the conversion of a single envelope or conflict with an
existing set of parts, and says when the envelope or an existing part is not one closed
LoD 2 shell standing on one level `GroundSurface` polygon. When it has none, the message
reads the shape: a single level polygon facing down at the lowest point but classified
otherwise is named, and the inspector offers to select it so that it can take the ground
class; an underside that slopes (a bridge deck stored as a building, its surfaces all
walls) is said to need more than a class change. The user can return to the selected building or select another one.
A failed geometry read can be retried from the same panel.

Two outline corners snapped to the same stored base side select the shared segment.
The tool keeps their coordinates in the database CRS and proposes the exact elevation
of a horizontal edge as the new base. The DTM can still suggest an alternative.
The viewport asks the author to choose the part when candidate base edges at different
levels coincide on screen.

The exposed facade retains its class above or beside a lower or narrower wing.
Roof correction, splitting and merging refuse to reshape a part across a virtual contact
created by this tool. Those tools require an edit that can update both sides of that contact.
The person supplies the evidence for interpreting a contact as virtual. Documented
physical partitions can be modeled with the appropriate interior or constructive features
when that evidence and those geometries are available. A wall the person has classified as
an `InteriorWallSurface` (the surface class tool) counts as a contact face like a wall, and
the tool refuses to declare a contact virtual across it: that class is the person's record
of a physical division.
