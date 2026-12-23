# Importing CityGML, Blender meshes and GeoJSON footprints

Each format creates a sourced draft change set. Review the proposed features and the
validation findings in the editor before committing. The same formats are available through
the [MCP tool](llm-tools.md#connecting-a-client).

## CityGML 3.0

EPSq reads CityGML 3.0 in its GML encoding (`.gml`, `.xml`) and creates its features in a draft
([ADR-0038](../adr/0038-import-citygml-files-as-drafts.md)). Use it for buildings and other
features that join a model and need a review. Load a whole city, or CityGML 1.0 and 2.0, with
[citydb-tool](deployment.md#importing-data).

### What the inspection shows

- **Features.** The file's top-level features, each with its class and how many it contains. An
  import takes up to 500, from a file of up to 200 MB. After committing them, open the file again
  for the rest.
- **CRS.** A file in the database CRS is ready to import. A file in another one is refused:
  EPSq does not reproject 3D models. If it names no CRS that EPSq recognizes, as German
  `urn:adv:crs:…` names, confirm that its coordinates are in the database CRS. For compound
  names EPSq compares the plan and the heights.
- **Identifiers.** A feature cannot be imported when the model already has it, or one it contains,
  or when the file gives one identifier to two features. Neither can a version the file says has
  ended. Existing features are never changed.
- **Content not imported as in the file.** Listed with the reason, and again in the review.

### What is kept

- Every class the database registers, at any depth (an ADE's included), with its `gml:id`. A feature
  without one gets a new identifier.
- Attributes of every registered type, with code spaces, units and parts, and generic attributes
  that have a name and one value.
- Relationships: contained features, and links (`xlink:href`) to other features of the file or
  to those imported from it before.
- `MultiSurface` and `Solid` geometries of polygons, at every LoD, with coordinates and polygon
  identifiers as written. Surfaces shared by link are resolved. The members of a composite surface are
  kept without the grouping. A surface used from behind (`OrientableSurface`) becomes one of
  its own, turned over.

### What is not

Addresses, appearances, points, curves, triangulated surfaces, implicit geometries, sets of
generic attributes, metadata of the whole file, and classes or properties the database has not
registered. The database dates each version itself, so the file's creation dates stay in the file.

### What is written

`POST /imports/citygml/inspect` (form field `file`) answers what the inspection shows.
`POST /imports/citygml` (`file`, JSON `mapping` with `{include, crs}`, and `intent`) writes the
draft: `include` lists objectids, and `crs` is the database's, given to confirm it. MCP
`map_import` does the same in one call with the file's text in `citygml`.

- A source of kind `dataset` titled with the file name and the model's own name, with the CRS and
  the file's SHA-256.
- One `create-feature` per top-level feature. Its generator, `epsq citygml import`, records the
  file's checksum, the CRS it names, whether a person confirmed it, and what was left out.
- One `set-property` for each value a property takes, on all the features that have it.

## Blender import package

The [Blender add-on](../../integrations/blender/README.md) exports selected meshes in a
local coordinate frame. EPSq classifies the meshes as CityGML building geometry
([ADR-0008](../adr/0008-blender-is-a-source.md)).

### Package format (v1)

The ZIP archive contains these two files.

```
manifest.json
geometry.glb
```

Example `manifest.json` for a courtyard survey in EPSG:25833.

```json
{
  "format": "epsq-import-package",
  "version": 1,
  "crs": "EPSG:25833",
  "origin": [292345.12, 4641234.56, 0.0],
  "units": "m",
  "source": {
    "title": "Courtyard photogrammetry survey",
    "kind": "import",
    "capturedAt": "2026-10-14",
    "accuracyMeters": 0.05,
    "blenderFile": { "name": "courtyard.blend" }
  },
  "objects": [{ "name": "Courtyard annex", "node": 4, "hint": { "class": "Building" } }]
}
```

- `origin` is added to glTF coordinates (Blender works in a local frame) to obtain CRS
  coordinates. glTF Y-up is converted to Z-up on import.
- `hint.class` is optional and advisory. The importer currently maps each mesh to a building.
- `crs` must match the database CRS and `units` must be `m`. Reproject meshes before export
  if they use a different CRS.
- The package's SHA-256 becomes the source's `checksum`. The creating operation records the
  Blender file's name and optional SHA-256 in `generator.inputs`.

### From package to draft

`POST /imports/inspect` (form field `package`) lists the meshes and their proposed features.
`POST /imports` (`package`, JSON `mapping` with `[{node, objectid, lod}]`, and `intent`)
writes the draft. MCP `map_import` inspects the package and creates the draft in one call
(ADR-0014). The geometry mapping is implemented in [mesh-import.ts](../../packages/geometry/src/mesh-import.ts).

- One `bldg:Building` per mesh object. Each triangle becomes one polygon (triangles are
  planar, so no fitting is needed, ADR-0006), dropped when smaller than 1 cm².
- Triangles are classified by their normal into the Construction module's thematic surfaces
  (OGC 20-010, Construction): up-facing (tilted more than ~15° from vertical) `RoofSurface`,
  sideways `WallSurface`, down-facing `GroundSurface` within 0.5 m of the lowest point and
  `OuterCeilingSurface` above it (eaves and overhang undersides). Surfaces of one kind facing
  the same compass octant form one boundary feature with a `lodXMultiSurface`.
- The LoD is chosen in the mapping (2 by default, or 3). A closed, consistently oriented mesh
  also becomes the building's `lodXSolid`. An open mesh imports as surfaces.

## GeoJSON building footprints

EPSq turns each accepted polygon into a LoD 1 building with a flat roof. To use GeoJSON
as a working reference instead, add it as a vector layer in the Model panel.

### The file

- The file accepts a GeoJSON `FeatureCollection` or a single `Feature` (RFC 7946). Each
  import is limited to 500 footprints so one person can review the change set.
- Coordinates are WGS 84 longitude and latitude (RFC 7946 §4) unless the file carries the
  older `crs` member naming an EPSG code (`EPSG:25833`, `urn:ogc:def:crs:EPSG::25833`, or the
  OGC URI). PostGIS reprojects the outlines into the database CRS when it recognizes the
  input CRS.
- Each `Polygon` or single-polygon `MultiPolygon` is a footprint. Inner rings form
  courtyards. EPSq reports why it skipped any feature. The importer skips other geometry
  types, features with multiple polygons, and invalid outlines such as crossing edges,
  corners closer than 1 cm, an area below 1 m², or a courtyard outside or touching its
  outline or another courtyard.
- A feature is known by its `name` property, else its `id`, else its position.

### Height and ground

- The height of each building comes from one numeric property of the file, which the person
  picks from those found (the editor shows each one's range), or one value for all.
- The ground is the lowest height of the polygon's corners when every corner has one.
  Otherwise enter a ground height. The editor suggests the median of the ground heights
  (the lowest points) of current top-level features within 100 m. Heights in the file
  must use the database's vertical reference.

### What is written

`POST /imports/footprints/inspect` (form field `file`) previews each footprint.
`POST /imports/footprints` (`file`, JSON `mapping` with
`{include, height: {property} | {value}, ground}`, and `intent`) writes the draft.
MCP `map_import` inspects the footprints and creates the draft from `geojson` in one call.
It uses the suggested ground height when `ground` is omitted.

- A source of kind `dataset` titled with the file name, with the file's CRS and SHA-256.
- One `create-feature` per footprint, made by the building tool (`buildBuilding`, LoD 1,
  flat roof). Its generator, `epsq footprint import`, records the building tool's inputs
  (footprint in the database CRS, heights, roof, LoD) and the file's checksum, the feature's
  position and `id` to trace the building back to the file and recover its input parameters.
- A `set-property` of `core:name` (OGC 20-010, AbstractObject `name`) per footprint whose
  feature has a `name` property, so the building is known in EPSq as in the file.
- For a courtyard, EPSq cuts the ring out of the ground and roof surfaces and adds
  inward-facing walls, keeping the solid closed. The building tool can reshape imported
  buildings with a simple footprint.
- Review any profile findings in the inspector and fill in required values before commit.

The importer maps the feature name, footprint and height. Set other attributes in the editor.
