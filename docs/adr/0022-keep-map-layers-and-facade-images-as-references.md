# ADR-0022: Keep map layers and facade images as references beside the model

- Status: Proposed
- Date: 2026-12-07

## Context

Imagery and GIS layers provide context over the model, each with its source, date and CRS.
They serve two purposes.

- **Map layers**, as GIS software offers them: imagery linked from a service (WMS, WMTS, XYZ
  tiles), as mapping agencies publish orthophotos and cadastral maps, and vector data from a
  file (GeoJSON, Shapefile, GeoPackage). They lie on the ground: draped on a terrain layer
  where one lies under them (ADR-0021), at a stated height where none does. Berlin publishes
  its TrueDOP 2024 as a WMS (EPSG:25833, 3857 and others) and as a WMTS in EPSG:25833 only, so
  imagery cannot be assumed to be in Web Mercator.
- **Facade images**: a rectified facade photo (an orthophoto of the elevation) or a plain
  photo, laid on a wall to model its details from it, windows first (R8).

CityGML 3.0 has an Appearance module for textures, and 3DCityDB v5 stores it (`appearance`,
`surface_data`, `tex_image`, [appearance module](https://docs.3dcitydb.org/1.2/3dcitydb/appearance-module/)).
A texture there is model content: changing it is a change set, and EPSq neither reads nor
draws appearances yet, nor does the Blender add-on export them. Roadmap R9 is about exactly
that: photos aligned to facades kept as textures, through edits and exports.

## Decision

- Map layers and facade images are **references**, like terrain layers (ADR-0021): kept in
  the ledger schema, never in `citydb`; each with its source (`epsq.source`), the person who
  added it and when; retired, not deleted; added and retired without a change set.
- `epsq.map_layer` holds a layer: its kind (`wms`, `wmts`, `xyz` or `vector`), name and
  source. A service is linked, not copied: its URL and parameters are stored, the source is a
  `dataset` titled with the URL. A vector file is copied: its features go to
  `epsq.map_feature` as PostGIS geometries in the file's CRS with their attributes as JSON,
  and the source is a `dataset` with the file's name and SHA-256.
- A layer lies **draped on the terrain** where a terrain layer is shown under it, otherwise
  at a **height** (0 m by default), in the model's height system. Placement, height, opacity
  and order are display settings and may change; kind, data and source do not.
- The editor fetches service images itself (the service must allow it, CORS). To lay an
  image on a surface it needs each vertex in the service's CRS: the server transforms a
  lattice over the surface with PostGIS and the editor interpolates within it, so any CRS
  PostGIS knows works and terrain, model and imagery agree. A WMS image is 2048 px on its
  longer side, as PNG (keeps transparency, for maps) or JPEG (three times faster, for photos),
  as the person chooses when adding the layer; WMTS and XYZ images are at most 64 tiles.
- Vector layers are kept simple, for drawing: outlines and points in one colour per layer,
  their attributes one click away (including inside polygons, outside their holes), and their vertices and edges snapped to by the drawing
  tools, in plan, like building corners and facades. No styling, labels or editing. A
  Shapefile is read from its `.shp`, `.dbf` and `.prj` dropped together; a zipped one is not
  read yet.
- `epsq.facade_image` holds an image (its bytes and size), the planar surface it lies on by
  objectid (a wall, mostly), its source (a `survey` of the surface, with the file's name and
  SHA-256), and two or more matched points, each an image pixel and a point on the surface in
  the database CRS: two give a similarity (a rectified image), three an affine map, four or
  more a homography (a photo rectified onto the wall's plane). The points may be changed;
  the image, its surface and its source not.
- Textures in the model (CityGML Appearance) and importing textured models stay in R9.
- GeoPackage is read in the editor with `sql.js` (SQLite compiled to WebAssembly, MIT,
  676 KB), loaded only when a GeoPackage is opened. GeoJSON and Shapefile are read without a
  dependency.

## Consequences

- Orthophotos, cadastral maps and vector data are in the view in a few clicks, shared by the
  project, without changing the city model or the `citydb` schema (ADR-0001).
- A linked service can change or disappear: the layer records the URL and when it was added,
  not the images seen then. A layer that must be kept as seen needs a file.
- Other 3DCityDB clients see none of this, as with terrain.
- A facade image helps modelling but leaves no texture in the model; R9 will decide how one
  becomes a CityGML texture, which may reuse the matched points. ADR-0025 decides it: a copy
  rectified to the wall's plane, laid by a change set.
