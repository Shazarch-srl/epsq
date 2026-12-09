# PLATEAU, Chiyoda mesh 53394620

A compatibility case (docs/architecture/compatibility.md): one mesh of Tokyo's Chiyoda ward
from Project PLATEAU, Japan's national programme of 3D city models. 107 buildings, 8 bridges
and 110 roads, 2,990 features once imported.

| Field   | Value                                                                                                                       |
| ------- | --------------------------------------------------------------------------------------------------------------------------- |
| Source  | [PLATEAU](https://www.mlit.go.jp/plateau/), Chiyoda-ku 2025 open data, mesh `53394620`: buildings, bridges, roads (`files`) |
| Licence | As published by PLATEAU for its open data; used for local checks only, not distributed                                      |
| CRS     | JGD2011 with JGD2011 heights (EPSG:6697): latitude and longitude in degrees                                                 |

What it tests: a geographic database CRS, axis order, bridges and roads beside buildings,
CityGML 2.0 with the i-UR ADE. The files give latitude first, so citydb-tool swaps the axes
on import. It drops the i-UR ADE, for which it has no module; the textures are only in the
full archive and are not imported.

EPSq opens this database read-only: it measures shapes in metres, which degrees are not.

```bash
pnpm compat:load plateau-chiyoda
```

The files are downloaded, not committed, and checked against the SHA-256 in `files`. The
editor runs at http://localhost:4343, the database on port 54343.
