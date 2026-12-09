# 3DBAG tile 7-304-592

A compatibility case (docs/architecture/compatibility.md): one tile of 3DBAG, the building
model of the Netherlands made from the BAG and AHN, in CityJSON. 2,148 buildings with one
building part each, 22,439 features once imported.

| Field   | Value                                                                                                       |
| ------- | ----------------------------------------------------------------------------------------------------------- |
| Source  | [3DBAG](https://3dbag.nl), release v20250903, tile `7-304-592` (`files`, 2.1 MB compressed)                 |
| Licence | As published by 3DBAG ([docs.3dbag.nl](https://docs.3dbag.nl)); used for local checks only, not distributed |
| CRS     | Amersfoort / RD New (EPSG:28992), heights NAP                                                               |

What it tests: LoD 0, LoD 1 and LoD 2 of the same building (citydb-tool keeps one of 3DBAG's
LoD 1.2 and 1.3), each surface stored once per LoD, attributes on every surface, codes from
another national model.

```bash
pnpm compat:load 3dbag-tile
```

The file is downloaded, not committed, and checked against the SHA-256 in `files`. The editor
runs at http://localhost:4342, the database on port 54342.
