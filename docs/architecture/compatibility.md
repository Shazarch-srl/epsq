# Compatibility with existing models

EPSq opens the CityGML models that already exist, each with its own classes, LoDs, CRS and
habits (AGENTS.md, "Write for every model"). The Berlin case is a test bed, not the target.
This record lists the models from other producers EPSq is checked against, what each one
showed, and what is still open.

## How a model is checked

Each model is a case folder with the files to download and their checksums (`files`) and the
stack it runs in (`stack.env`): the dev stack under its own project name, ports and CRS, with
the generic profile. `sh cases/compat.sh <case>` downloads, checks and imports the files with
citydb-tool 2.0.0 and starts the editor. Then:

1. **Read.** Every current feature through the API: the feature, its surfaces, its shell, its
   parts, its class change, its geometry check and its version's mesh, and the area's mesh.
2. **Edit.** On existing features: an attribute, a surface's class, the roof, the class.
   Each is committed through a change set, or refused with a reason a person can act on.
3. **Exchange.** `sh packages/db/scripts/exchange.sh epsq-<case> cases/<case>/.cache/stack.env`
   exports the history and the current model and reads them back (ADR-0023).

## Models

| Case                                                     | Producer, format           | CRS                    | What it brings                                                       |
| -------------------------------------------------------- | -------------------------- | ---------------------- | -------------------------------------------------------------------- |
| [berlin-mitte](../../cases/berlin-mitte/README.md)       | Berlin, CityGML 1.0, AdV   | EPSG:25833             | LoD 2 with building parts, codes without code space                  |
| [ogc-examples](../../cases/ogc-examples/README.md)       | OGC examples, CityGML 3.0  | EPSG:25832             | LoD 3 with openings and interiors, storeys, units, xlinks, addresses |
| [3dbag-tile](../../cases/3dbag-tile/README.md)           | 3DBAG, CityJSON 2.0        | EPSG:28992             | LoD 0, 1 and 2 of the same buildings, attributes on every surface    |
| [plateau-chiyoda](../../cases/plateau-chiyoda/README.md) | PLATEAU, CityGML 2.0, i-UR | EPSG:6697 (geographic) | Buildings, bridges and roads in degrees; an ADE                      |

## What they showed

Fixed in EPSq, each with a test:

- **Openings in BIM-style LoD 3.** The FZK-Haus models a wall as several polygons around a
  window, not one polygon with a hole: `geometry.opening-outside-host` flagged 29 of its 32
  openings. Version 2 of the rule accepts an opening that seals a gap between the pieces of
  its host (validation.md). The two left are real: windows 0.8 to 3.2 m from their wall.
- **Several LoDs of the same surfaces.** 3DBAG stores each surface once per LoD. The shape
  tools read LoD 1 and LoD 2 together and saw two ground polygons. They now read one LoD,
  the highest below 3 (`containedSurfaces`): 315 of 315 sampled parts read.
- **A lower LoD left behind.** Redrawing LoD 2 ended the LoD 1 surfaces and kept the LoD 1
  solid, out of step. Now the roof, split and merge tools end the whole lower LoD of what they
  redraw, say so before the change, and the earlier version keeps it (ADR-0029).
- **A geographic database CRS.** In degrees, every tolerance and length in metres is wrong
  (a centimetre would be a kilometre). EPSq opens such a database read-only and says why, and
  does not run the geometry checks; reading, the view and the exchange work.
- **Openings on LoD 3 alone.** The opening tool works on an LoD 3 copy of the LoD 2 shell; on
  a building with LoD 3 walls only it now says so instead of "no wall that takes openings".
- **Plurals.** The inspector said "3 building furnitures"; class labels now have plurals.

Found in the data or in citydb-tool, not in EPSq:

- citydb-tool does not reproject. Two OGC examples are in other CRSs (Gauss-Krüger zone 4,
  EPSG:3946) and land far from the FZK-Haus in the EPSG:25832 database; one database holds
  one CRS. The FZK-Haus and `building_unit_example_1` overlap: their files share coordinates.
- The FZK-Haus's rooms refer to furniture and installations with `xlink:href` values that lack
  `#`, or are empty. citydb-tool does not export these references, so the history read back
  lacks 15 furniture and 10 installation references.
- 3,403 invalid rings on the FZK-Haus's furniture and railings: triangles under a millimetre.
- PLATEAU's files give latitude first, as EPSG:6697 orders its axes; the case imports them with
  citydb-tool's `--transform=swap-xy`. citydb-tool drops the i-UR ADE (217 properties), and the
  textures are only in PLATEAU's full archive.
- CityJSON export rounds coordinates to a millimetre on a grid of its own: every 3DBAG
  geometry differs from the source below a millimetre. The history (CityGML) reads back the
  same.

## What importing in the editor needs

EPSq [imports CityGML 3.0 files](imports.md#citygml-30) as drafts. This is what the same files
showed about it, and what the earlier versions and ADEs would take.

| File                                        | Result                                                                                                                                                                                   |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OGC building units and storeys (3.0)        | 41 features, all content kept, links between storeys and units included                                                                                                                  |
| OGC building with attributes (3.0)          | 12 features; height, external reference and generic attributes kept, address and creation date reported                                                                                  |
| OGC FZK-Haus (3.0)                          | 120 features in under 2 s; 25 broken links, address and 2 appearances reported. 3,407 defects of its geometry, of five kinds, block the commit until each kind is accepted with a reason |
| OGC Opéra de Lyon (3.0)                     | Refused in an EPSG:25832 model, as it is in EPSG:3946. In its own CRS: 5 features, 8 polygons with open outlines and the address reported                                                |
| Berlin LoD 2 tile (1.0), PLATEAU mesh (2.0) | Refused with the version                                                                                                                                                                 |

[A test](../../apps/server/src/citygml.db.test.ts) commits the four OGC files and compares every
identifier, coordinate and attribute with the file, when they are downloaded.

- **CityGML 1.0 and 2.0** have the features and geometry EPSq keeps, under other names: the boundary
  surfaces moved to the Construction module, `measuredHeight` became a `con:height`, `gen:stringAttribute`
  a `gen:StringAttribute`, and LoD 4 is gone. Berlin's tile would need little
  more than that mapping: its terrain intersection curves would be reported as left out. citydb-tool already does it for loading.
- **PLATEAU** also needs appearances (over 60,000 elements in one mesh), footprints given as roof
  edges, and a metric CRS.
- **ADEs.** A class the database registers is imported like any other. PLATEAU's `uro` elements
  (7,983 in the mesh) are properties added through ADE hooks, which the registry does not read
  yet: they would be reported as left out.

## Edits on existing features

| Case            | Attribute | Surface class                        | Roof                  | Class change                  |
| --------------- | --------- | ------------------------------------ | --------------------- | ----------------------------- |
| berlin-mitte    | committed | committed                            | committed             | committed                     |
| ogc-examples    | committed | committed; refused on attributed one | committed             | committed; refused with rooms |
| 3dbag-tile      | committed | refused: surfaces carry attributes   | committed; LoD 1 ends | refused: holds building parts |
| plateau-chiyoda | read-only | read-only                            | read-only             | read-only                     |

Every refusal names its reason in the tool. On 3DBAG, five roof corrections that ended their
parts' LoD 1 read back the same in the history, the LoD 1 on the versions they ended.

## Open

- **LoD 1 after an edit.** A redrawn feature has no LoD 1 any more (ADR-0029); a tool could
  derive an LoD 1 block from the new LoD 2 for models whose users need it.
- **Editing in a geographic CRS.** Measuring and drawing in a local metric frame, converted at
  the database's edge. Until then such a database is read-only.
- **ADEs.** citydb-tool drops ADEs it has no module for (PLATEAU's i-UR); EPSq can only show
  what the database holds.
