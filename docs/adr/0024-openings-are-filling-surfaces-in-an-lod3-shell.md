# ADR-0024: Model openings as filling surfaces in an LoD 3 shell beside LoD 2

- Status: Proposed
- Date: 2026-12-08

## Context

Roadmap R8 asks for windows and doors on existing buildings: pick the wall, place and size the
opening, check it against the facade, correct it later, and keep window, wall and geometry
consistent in the database and the export. The models EPSq maintains are LoD 2 surface models
(Berlin's tile: walls, roofs, ground and closure surfaces bounding each building or part, and
an `lod2Solid` repeating their polygons).

CityGML 3.0 (OGC 20-010, Construction module) gives two ways to model an opening:

- `con:AbstractConstructionSurface.fillingSurface` → `con:WindowSurface` or `con:DoorSurface`:
  "the surfaces that seal the openings of the construction surface". It needs nothing but the
  boundary surfaces a surface model already has.
- `con:AbstractConstructiveElement.filling` → `con:Window` or `con:Door`, a space filling an
  opening of a constructive element (`bldg:BuildingConstructiveElement`: a wall as a solid).
  It needs walls modelled as solids, which surface models do not have.

citydb-tool 1.4.1 imports CityGML 2.0's `bldg:opening` (a `bldg:Window` or `bldg:Door` on a
boundary surface) as the first: a `con:WindowSurface` or `con:DoorSurface` under the wall's
`con:fillingSurface` (checked on 2026-12-08 with a scratch 3DCityDB).

Every thematic surface may carry `lod2MultiSurface` and `lod3MultiSurface` (3DCityDB metadata,
`core:AbstractThematicSurface`), so CityGML 3.0 allows openings in LoD 2. CityGML 2.0 allows
them only from LoD 3, as does the AdV LoD2-DE profile Berlin's data follows. Asked which LoD
openings belong to, the maintainer chose (2026-12-08) an LoD 3 shell beside the surveyed LoD 2
one, over LoD 3 on the host wall alone (an incomplete LoD 3) and over openings in LoD 2
(changing the survey, and not exportable to CityGML 2.0).

## Decision

1. **Openings are filling surfaces.** A window or door is a `con:WindowSurface` or
   `con:DoorSurface` under its wall's `con:fillingSurface`, with an `lod3MultiSurface`. No
   `con:Window` or `con:Door` spaces: they fill constructive elements, which surface models
   lack.
2. **An LoD 3 shell beside LoD 2.** The first opening gives the building or building part an
   LoD 3 shell: every boundary surface gets an `lod3MultiSurface` copying its LoD 2 polygons,
   and the feature an `lod3Solid` when it has an `lod2Solid`. In LoD 3 the host wall has a hole
   for each opening, sealed by the opening's polygon, so the solid stays closed. An opening
   standing on the wall's base is a notch in the wall's outline instead (a hole may not touch
   the outline), and the surfaces sharing that base edge (the ground) take the notch's
   corners. LoD 2 stays as surveyed. When the last opening goes, the LoD 3 shell goes with it:
   it exists to hold openings.
3. **An opening is a rectangle in its wall's plane**: its offset from the wall's left end seen
   from outside, its sill above the wall's lowest point (0 for a notch), its width and height.
   Openings go in vertical walls (within 2°) made of one polygon, keep 1 cm inside the wall's
   outline and from its holes and each other. Moving or resizing an opening keeps its objectid;
   it stays in its wall, and one in another wall is a new opening. A committed one keeps its
   class too, as every feature does: a window that should be a door ends, and a door is added.
4. **One reshape per change.** Placing, moving or removing openings is a `reshape-feature`
   (ADR-0017) of the building or part, generator `epsq openings`, whose tree names only LoD 3
   properties, so the reshape keeps LoD 2 as it is. A tree may list `emptied` properties whose
   values all end though it gives none: a wall's last opening, or the LoD 3 shell.
5. **LoD 3 made elsewhere is left alone.** When a feature's LoD 3 shell has more polygons than
   its LoD 2 one, or an opening that is not a rectangle in its wall, the tool refuses it: it
   would lose that detail (Blender, ADR-0008, is the place for it).
6. **The LoD 2 tools carry openings into the new shape.** Correcting the roof, splitting and
   merging rebuild LoD 2, then the LoD 3 shell from it: each opening goes in the wall of the
   new shape whose plane holds it and whose stretch covers it, measured again from that wall's
   left end. In its own wall it keeps its objectid; in another wall (on the piece a split cuts
   off, or on the outline a merged neighbour brings) it is a new opening, as that wall is new.
   An opening that would have no wall (a cut through it, its wall gone) or no longer fits (a
   lower roof) stops the tool until it is moved or removed. The openings are read as they
   stand, from a reshape pending in the change set if there is one.
7. **Shown and checked.** The view draws each feature at the highest LoD it has. The rule
   `geometry.opening-outside-host` checks that each opening's corners lie in its host's plane,
   on the edge of the hole or notch it seals.

## Consequences

- An LoD 3 model is complete and closed wherever there are openings, and LoD 2 clients and
  exports see the survey unchanged. Geometry is stored twice on those features.
- Openings exported by citydb-tool are CityGML 2.0's openings too, so older tools read them.
- Openings in roofs (skylights) and non-rectangular openings wait for a case that needs them.
