# Berlin's parcels and streets under the case tile

Two map layers for the case's example in EPSq Desktop (ADR-0022, ADR-0033): what lies on the
ground around the buildings, from Berlin's official services. Real data, only cut.

| File              | What it holds                                                   | Service                                                |
| ----------------- | --------------------------------------------------------------- | ------------------------------------------------------ |
| `parcels.geojson` | 578 parcels of the cadastre (ALKIS Flurstücke): number and area | `https://gdi.berlin.de/services/wfs/alkis_flurstuecke` |
| `streets.geojson` | 151 street segments (Detailnetz): name, key and class           | `https://gdi.berlin.de/services/wfs/detailnetz`        |

| Field      | Value                                                                                          |
| ---------- | ---------------------------------------------------------------------------------------------- |
| Source     | Senatsverwaltung für Stadtentwicklung, Bauen und Wohnen Berlin, Geoportal Berlin               |
| Downloaded | 2026-12-12                                                                                     |
| Licence    | Datenlizenz Deutschland – Zero – Version 2.0 (dl-de/zero-2-0), as each service's `Fees` states |
| CRS        | ETRS89 / UTM zone 33N (EPSG:25833)                                                             |

Each is the service's answer to `GetFeature` (WFS 2.0.0, GeoJSON) for the area of the
[terrain](../dgm1/README.md), x 392000–393110 and y 5819000–5820080:

```text
…?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=alkis_flurstuecke:flurstuecke
  &SRSNAME=EPSG:25833&OUTPUTFORMAT=application/json
  &BBOX=392000,5819000,393110,5820080,urn:ogc:def:crs:EPSG::25833
```

(`detailnetz:c_strassenabschnitte` for the streets.) Features that cross the edge are whole.
Coordinates are rounded to the millimetre, features sorted by identifier, and only these
attributes kept: `fsko`, `namgmk`, `fln`, `zae`, `nen` and `afl` for a parcel (its key, district, sheet,
number and official area in m²); `strassenname`, `strassenschluessel`, `strassenklasse`,
`strassenklasse2` and `element_nr` for a street.

They are committed, like the terrain, because the services answer with today's data and keep
no earlier state. They say nothing about owners: the public service does not publish them.
