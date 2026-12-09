# OGC CityGML 3.0 examples

A compatibility case (docs/architecture/compatibility.md): the building examples of the OGC
CityGML 3.0 GML encoding, the first CityGML 3.0 files and the richest in LoD 3, interiors and
references. Four buildings, 178 features once imported.

| Field   | Value                                                                                                                                |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Source  | [opengeospatial/CityGML3.0-GML-Encoding](https://github.com/opengeospatial/CityGML3.0-GML-Encoding), `resources/examples/Building/`  |
| Files   | FZK-Haus LoD 3 with interior, building units and storeys with xlinks, LoD 2 with attributes, Opéra de Lyon with an address (`files`) |
| Licence | Not stated beside the examples; used for local checks only, not distributed                                                          |
| CRS     | ETRS89 / UTM zone 32N (EPSG:25832), the FZK-Haus's                                                                                   |

What it tests: openings modelled BIM-style (a wall made of pieces around each window),
LoD 3 without LoD 2, building furniture, installations, rooms, storeys and units, references
between them, addresses. Two files are in other CRSs (Gauss-Krüger zone 4 and EPSG:3946):
citydb-tool does not reproject, so they stand elsewhere in this database.

```bash
pnpm compat:load ogc-examples
```

The files are downloaded, not committed, and checked against the SHA-256 in `files`. The
editor runs at http://localhost:4341, the database on port 54341.
