# Berlin's parcels under the case tile

A vector map layer for the case's example in EPSq Desktop (ADR-0022, ADR-0033): the cadastral
parcels the buildings stand on, from Berlin's official service. Real data, only cut.

| Field      | Value                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------- |
| File       | `parcels.geojson`: 578 parcels (ALKIS Flurstücke), with number and area                      |
| Source     | Senatsverwaltung für Stadtentwicklung, Bauen und Wohnen Berlin, Geoportal Berlin             |
| Service    | `https://gdi.berlin.de/services/wfs/alkis_flurstuecke`                                       |
| Downloaded | 2026-12-12                                                                                   |
| Licence    | Datenlizenz Deutschland – Zero – Version 2.0 (dl-de/zero-2-0), as the service's `Fees` state |
| CRS        | ETRS89 / UTM zone 33N (EPSG:25833)                                                           |

It is the service's answer to `GetFeature` (WFS 2.0.0, GeoJSON) for the area of the
[terrain](../dgm1/README.md), x 392000–393110 and y 5819000–5820080:

```text
…?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=alkis_flurstuecke:flurstuecke
  &SRSNAME=EPSG:25833&OUTPUTFORMAT=application/json
  &BBOX=392000,5819000,393110,5820080,urn:ogc:def:crs:EPSG::25833
```

Parcels that cross the edge are whole. Coordinates are rounded to the millimetre, parcels sorted
by identifier, and only these attributes kept: `fsko`, `namgmk`, `fln`, `zae`, `nen` and `afl`
(key, district, sheet, number and official area in m²).

It is committed, like the terrain, because the service answers with today's data and keeps no
earlier state. It says nothing about owners: the public service does not publish them.
