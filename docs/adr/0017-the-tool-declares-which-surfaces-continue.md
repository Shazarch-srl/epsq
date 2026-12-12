# ADR-0017: Reshape a feature as a new version of its tree; the tool declares which surfaces continue

- Status: Accepted (2026-12-06; rule B chosen by the maintainer, on the condition that a later
  roof modeler working face by face fits without changing it)
- Date: 2026-12-06

## Context

The [roof correction tool](../tutorial/berlin-mitte.md#2-correct-the-court-from-the-survey)
corrects the roof of an existing building part while keeping its identity. The
Berlin case's part `DEBE3DHRvSUoxIfN` shows what such a part holds: a footprint of 15 corners
with a rounded corner; 9 walls and 6 closure surfaces, one on each footprint edge (the
closures are where the part meets its neighbours); a stepped roof of 3 roof surfaces with 3
walls standing on the roof between its levels, not on the footprint. Each polygon has its own
`gml:id`, which the part's `lod2Solid` reuses.

EPSq keeps an objectid across the versions of one real-world object (ADR-0003, ADR-0010), and
the history export writes it as `gml:identifier` (ADR-0015). What the specification says
(OGC 20-010):

- §6.2.1 and §8.2.1.4: `featureID` tells versions apart; `identifier` is the same for all
  versions of one real-world object and stays stable over its life.
- §7.13 (Versioning): a transaction inserts, deletes or replaces versions of features. It says
  nothing on the parts or surfaces of a feature whose shape changes.
- §8.2.1.11: a space boundary is a real-world areal entity, with an identity of its own.
- §8.15.1.17: a RoofSurface delimits the major roof parts.
- §8.2.1.19: a ClosureSurface is virtual: it closes a space where nothing real does.

So when a roof is reshaped, which of the part's surfaces remain the same objects is ours to
decide. Three rules were weighed:

- **(A) By correspondence:** a surface keeps its objectid while it still matches a face (walls
  by footprint edge, roof faces by the eaves they rest on). Keeps the most history and outside
  references (textures, solar data on a face), but the matching is hard to explain and can be
  ambiguous.
- **(B) By the footprint:** what stands on the footprint keeps its objectid; the reshaped roof
  is a new roof. Easy to predict; a small correction (raising a ridge) still renews the faces.
- **(C) Everything new but the part**, as citydb-tool's re-import does. Simplest; loses
  surface history and every outside reference to a surface.

## Decision

1. **A `reshape-feature` operation** records the new geometry of a current feature as a
   feature tree (`NewFeature`, ADR-0012) built by a geometry tool, with the tool and its inputs
   for provenance. As with `create-feature`, replay writes exactly what was validated.
2. **Identity is declared by the tool, never inferred.** In the tree, a contained feature with
   the objectid of a current contained feature is a new version of it; one with a new objectid
   is created; a current contained feature under a property the tree uses that the tree leaves
   out is terminated. The commit never matches surfaces by geometry.
3. **What a reshape replaces:** the geometry properties the tree names (on the feature and on
   the contained features it keeps), and the contained features under the properties the tree
   names. Everything else is copied as ADR-0010 says: attributes, other geometry (a terrain
   intersection curve), other contained features, appearances.
4. **Rule (B) for the roof tool.** The footprint does not change, with one exception the
   person chooses (added 2026-12-07): corners closer than 1 cm, which the kernel refuses
   (ADR-0006), are joined only when the person says so; each moves onto the corner before it,
   by less than 1 cm, the surface standing on the vanished edge ends, and the generator inputs
   record `joinCloseCorners`. Splits and merges read parts the same way (ADR-0018). The ground surface, and every
   wall and closure surface standing on a footprint edge, keep their objectid and class; a
   surface standing on several edges keeps one objectid with a polygon per edge; an edge with
   no surface gets a new wall. Every roof surface, and every surface not standing on the
   footprint (walls between roof levels, dormers), is terminated; the new roof's surfaces get
   new objectids. Geometry and polygon ids are new in every version.
5. **Later tools fit without a new ADR.** A tool that edits roof faces one at a time declares
   the face it continues by keeping its objectid, under point 2; commit, ledger and export do
   not change. A tool's identity rule is written in its doc comment and in
   `docs/architecture/overview.md`. Changing point 2 needs a new ADR.
6. **Commit** (ADR-0010 step 4): on the copied tree, the named geometry properties and their
   geometry rows are replaced, the copies of left-out contained features are removed (their
   old rows are terminated with the rest), new contained features are inserted, and the
   envelope of the feature and of the features containing it is recomputed. The ledger
   records `modify` for what continues, `terminate` for what was left out and `create` for
   what is new.
7. **Validation** checks a reshaped tree's geometry with the same rules as a created one.
8. A correction changes database time only: `valid_from` is copied (OGC 20-010 §8.2.1.5).

## Consequences

- A roof correction keeps the part, its ground, walls and closure surfaces: references to them
  (an address on the part, a facade survey on a wall) survive. References to the old roof's
  faces stop at the terminated version, by design of rule (B).
- Adjacent parts stay adjacent: the footprint and so the shared edges do not change. Each part
  closes itself, so a neighbour's closure surface is not touched by the correction.
- Textures and materials mapped on replaced geometry are not carried over: the new polygons
  do not match their texture coordinates. Earlier versions keep them. Since ADR-0025 a texture
  whose coordinates are affine in its plane (a rectified facade image) is recomputed on them.
- Gable roofs, which needed a rectangle, are built over any footprint whose ridge line crosses
  the outline exactly twice; hip roofs still need a rectangle.
- A face-by-face roof modeler (later) and rule (A) both fit point 2: either can keep a face's
  objectid when it decides the face continues.
