# Footprints from GeoJSON

Building footprints are the most common data a city already has (cadastre, OpenStreetMap,
planning drafts). EPSq turns a GeoJSON file of them into LoD 1 buildings, a block with a
flat roof per polygon, in a draft change set whose source is the file. Like every import
it proposes and a person commits (ADR-0007).

## The file

- GeoJSON (RFC 7946): a `FeatureCollection` or one `Feature`; at most 500 footprints at a
  time, so one person can review the change set.
- Coordinates are WGS 84 longitude and latitude (RFC 7946 §4) unless the file carries the
  older `crs` member naming an EPSG code (`EPSG:25833`, `urn:ogc:def:crs:EPSG::25833`, or the
  OGC URI). PostGIS reprojects the outlines into the database CRS; a CRS it does not know is
  refused.
- Each `Polygon`, or `MultiPolygon` of one polygon, is a footprint; its inner rings are
  courtyards. Anything else is listed as skipped with the reason: other geometry types,
  several polygons in one feature (one feature per building), and outlines the building tool
  refuses once in the database CRS (crossing edges, corners closer than 1 cm, less than
  1 m², a courtyard outside the outline or touching it or another courtyard).
- A feature is known by its `name` property, else its `id`, else its position.

## Height and ground

- The height of each building comes from one numeric property of the file, which the person
  picks from those found (the editor shows each one's range), or one value for all.
- The ground is the lowest height of the polygon's corners when every corner has one.
  Otherwise the person enters it; the editor suggests the median lowest height of the
  current top-level features within 100 m, the ground they stand on. EPSq assumes heights
  in the file use the database's vertical reference; it does not transform them.

## What is written

`POST /imports/footprints/inspect` (form field `file`) answers what each footprint would
become; `POST /imports/footprints` (`file`, `mapping` as JSON
`{include, height: {property} | {value}, ground}`, `intent`) writes the draft
(`apps/server/src/footprints.ts`). MCP `map_import` does both for a model when given
`geojson` instead of `package` (ADR-0014); without `ground` it takes the suggested one.

- A source of kind `dataset` titled with the file name, with the file's CRS and SHA-256.
- One `create-feature` per footprint, made by the building tool (`buildBuilding`, LoD 1,
  flat roof). Its generator, `epsq footprint import`, records the building tool's inputs
  (footprint in the database CRS, heights, roof, LoD) and the file's checksum, the feature's
  position and `id`, so each value traces back to the file and the editor's building tool can
  reshape the building.
- A `set-property` of `core:name` (OGC 20-010, AbstractObject `name`) per footprint whose
  feature has a `name` property, so the building is known in EPSq as in the file.
- A courtyard cuts its ring out of the ground and roof surfaces and gets a wall on each of
  its edges, facing into it, so the solid stays one closed shell. Such a building has a flat
  roof, and the building tool, which draws no courtyards, does not offer to reshape it.
- The change set is validated like any other; the profile's findings (a missing function or
  roof type) are filled in from the inspector before commit.

Not yet: other attributes from the file's properties (function, roof type), roof shapes.
