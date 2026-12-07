# ADR-0021: Keep a DTM as a reference layer beside the model

- Status: Proposed
- Date: 2026-12-07

## Context

Roadmap R6 asks for a terrain model taken as a mapping agency publishes it: a GeoTIFF, an
ESRI ASCII Grid or an XYZ grid (German states publish DGM1 as 1 km tiles of 1 m cells, one
million heights). The person uses it to see the ground under the model, to read the ground
height a new feature stands on and to check buildings against it. It is a reference for
editing, as a survey sheet is, not something EPSq edits.

CityGML 3.0 models terrain in the Relief module: a `ReliefFeature` made of components, among
them a `RasterRelief` whose grid is a coverage and a `TINRelief` whose geometry is a
triangulated surface ([OGC 20-010 §§7.10 and 8.10](https://docs.ogc.org/is/20-010/20-010.html#toc57)).
3DCityDB v5 keeps no coverage: its metadata gives `dem:RasterRelief` no property at all,
while `dem:TINRelief` has `tin`, a `core:TriangulatedSurface` stored in `geometry_data`
(the metadata in `citydb.objectclass`, checked in the dev database; geometries as the
[geometry module](https://docs.3dcitydb.org/1.2/3dcitydb/geometry-module/) stores them). A grid turned into a TIN is two million
triangles per DGM1 tile in one geometry, and storing it as a feature would make adding a
reference a change set to review and commit (ADR-0004, ADR-0007).

## Decision

- A DTM imported from a file is a **reference layer**, kept in the ledger schema as
  `epsq.terrain`, never in `citydb`: the grid as the file gives it (west and north edges,
  cell size, columns, rows, heights as 32-bit floats from the north-west corner, row by row,
  no-data as NaN), its horizontal CRS as an EPSG code, its vertical datum as an EPSG code or
  stated unknown, the source it comes from (`epsq.source`, kind `dataset`, with the file's
  name and SHA-256), the person who added it and when. A layer is retired, with who and
  when, not deleted.
- Adding or retiring a layer is not a domain operation on the model: it changes no feature,
  so it needs no change set. Using a layer is recorded where it matters: a ground height read
  from it names the layer's source in the change set that uses it (roadmap R6 step 3).
- The editor reads the file (`@epsq/geometry`: ESRI ASCII Grid, XYZ and baseline GeoTIFF,
  without a new dependency), shows what it understood and where the tile falls, asks what the
  file does not say, and sends the grid as binary; the server checks its shape and CRS
  before storing it.
- The ground a feature stands on, read from a layer, is the terrain's **lowest point along
  its outline** (cells interpolated between centres, the outline sampled every cell). Berlin's
  LoD 2 buildings stand that way on its DGM1: against the lowest point the median offset is
  0.10 m below and 44% are within 0.1 m; against the mean or the highest the offsets spread
  further. The editor suggests it, with the highest point beside it.
- Buildings are checked against the same reading: the rule `geometry.ground-offset` warns
  beyond 0.5 m above or 2 m below, the spread Berlin's tile keeps (95% of 1,546 buildings and
  parts between 1.93 m below and 0.13 m above). A warning, not an error: the terrain may be the
  one that is off, or in another vertical datum.
- The 3D view draws a layer from a mesh the server makes at the detail asked for, its corners
  transformed by PostGIS from the layer's CRS to EPSG:4978, as features are drawn: terrain and
  buildings agree wherever both are right. Close up, the view also asks for the cells around
  what the camera looks at, finer, and draws them in place of the whole there.
- A `dem:TINRelief` already in `citydb` is model content and stays there; the view reads it
  as terrain too. Turning a reference layer into Relief features is a separate operation,
  decided when a real case needs it.

## Consequences

- Terrain in any format the readers know is in the view in a few clicks, without changing
  the city model or the `citydb` schema (ADR-0001).
- Other 3DCityDB clients do not see reference layers; they see the model, as before. A
  project that wants its terrain in the model needs the Relief operation above.
- Heights read from a layer depend on its vertical datum: a layer whose datum differs from
  the model's, or is unknown, is said so wherever its heights are used (roadmap R6 step 6).
- A whole tile is stored at full resolution (4 MB for DGM1) and never drawn whole: 400 points
  along its longer side, and the cells within a few hundred metres of the camera's target at
  up to full resolution (about 5 MB for 300 m of DGM1).
