# Blender interoperability

Blender prepares spatial raw material; Gromatica turns it into classified, validated, sourced
CityGML (ADR-0008).

## Gromatica import package (v1)

A `.zip` with:

```
manifest.json
geometry.glb
```

`manifest.json`:

```json
{
  "format": "gromatica-import-package",
  "version": 1,
  "crs": "EPSG:25833",
  "origin": [292345.12, 4641234.56, 0.0],
  "units": "m",
  "source": {
    "title": "Photogrammetry block 12, flight 2026-10",
    "kind": "import",
    "capturedAt": "2026-10-14",
    "accuracyMeters": 0.05,
    "license": "internal",
    "blenderFile": { "name": "block12.blend", "sha256": "…" }
  },
  "objects": [{ "name": "Balcony.003", "node": 4, "hint": { "class": "BuildingInstallation" } }]
}
```

- `origin` is added to glTF coordinates (Blender works in a local frame) to obtain CRS
  coordinates. glTF Y-up is converted to Z-up on import.
- `hint` is optional and advisory; classification is confirmed in Gromatica.
- `crs` must be the database CRS (Gromatica does not reproject) and `units` metres.
- The package's SHA-256 becomes the source's `checksum`; the Blender file's name and hash
  are recorded with each created feature (the operation's `generator.inputs`).

## From package to draft

`POST /imports/inspect` (form field `package`) answers what the package holds and what each
object would become; `POST /imports` (`package`, `mapping` as JSON
`[{node, objectid, lod}]`, `intent`) writes the draft change set; MCP `map_import` does both
for a model (ADR-0014). Only buildings are mapped so far
(`packages/geometry/src/mesh-import.ts`, decided 2026-12-04):

- One `bldg:Building` per mesh object. Each triangle becomes one polygon (triangles are
  planar, so no fitting is needed, ADR-0006), dropped when smaller than 1 cm².
- Triangles are classified by their normal into the Construction module's thematic surfaces
  (OGC 20-010, Construction): up-facing (tilted more than ~15° from vertical) `RoofSurface`,
  sideways `WallSurface`, down-facing `GroundSurface` within 0.5 m of the lowest point and
  `OuterCeilingSurface` above it (eaves and overhang undersides). Surfaces of one kind facing
  the same compass octant form one boundary feature with a `lodXMultiSurface`.
- The LoD is chosen in the mapping (2 by default, or 3). A closed, consistently oriented mesh
  also becomes the building's `lodXSolid`; photogrammetry meshes usually have no bottom and
  stay surfaces only.

## Add-on scope

Select objects → fill source fields (prefilled from the scene) → write package. Nothing else (sending
it straight to a running Gromatica server is not built yet). Origin and CRS are read from BlenderGIS / scene properties
when present.
