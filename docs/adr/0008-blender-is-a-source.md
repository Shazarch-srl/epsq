# ADR-0008: Blender is a data source, not an authority

- Status: Accepted
- Date: 2026-12-03

## Context

Blender is where much spatial raw material is prepared: photogrammetry meshes, BlenderGIS
terrain and OSM, point-cloud derived surfaces, detailed LoD3 elements. Two Blender CityGML
add-ons exist (virtualcitySYSTEMS, May 2026, inactive since; HCU City Modeler, Nov 2026); both
treat Blender as the working copy of the city model.

## Decision

- The Blender integration exports a **Gromatica import package**: `manifest.json` (CRS, origin
  offset, units, source description, file checksum, per-object hints) plus `geometry.glb`.
- The package enters Gromatica as a `source` of kind `import`; mapping to CityGML classes happens
  in Gromatica (by the user or `map_import`), producing a draft change set.
- Gromatica does not round-trip its working model through Blender.

## Consequences

- The Blender add-on stays small and stable against Blender API churn.
- Imported geometry is validated and classified like everything else; provenance records the
  Blender file it came from.
