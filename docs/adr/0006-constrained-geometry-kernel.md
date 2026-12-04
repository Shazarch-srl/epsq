# ADR-0006: Use a constrained geometry kernel, not a general modeller

- Status: Accepted
- Date: 2026-12-03

## Context

Most city-model editing uses a small vocabulary: planar polygons with holes, footprints,
extrusions, parametric roofs, building parts, openings on planar walls, splits and merges.
A general B-rep kernel would take years; general mesh editors (Blender) produce geometry that
must be re-validated and re-classified afterwards.

## Decision

- `@gromatica/geometry` offers only operations that keep CityGML validity by construction:
  planar polygons, closed shells, consistent orientation, openings inside their host surface.
- Authoring is **class-first**: the user picks what they are making (e.g. a Building at LoD2)
  and the tool produces correctly classified surfaces (GroundSurface, WallSurface,
  RoofSurface, …). Geometry is never created "unclassified".
- Coordinates are stored in the database CRS in double precision; rendering uses a local origin.
- Free-form or textured detail (LoD3 ornament, photogrammetry cleanup) is done elsewhere and
  imported through the Blender bridge (ADR-0008).

## Consequences

- Validation becomes mostly confirmation, not repair.
- Each geometry tool is per-class work; this is where coverage grows milestone by milestone.
