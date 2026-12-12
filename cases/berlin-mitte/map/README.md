# Cadastral building footprints for Berlin Mitte

The **Building footprints** layer in EPSq Desktop holds two official ALKIS building
outlines within the demo tile. Their bounding boxes are clear of the LoD 2 buildings in
the pinned CityGML tile, so either can be traced as a new building in the editor.

| ALKIS ID           | Street          | Building use                | Storeys above ground |     Area |
| ------------------ | --------------- | --------------------------- | -------------------: | -------: |
| `DEBE01AL1mr0001R` | Rungestraße     | Garage                      |                    1 | 69.33 m² |
| `DEBE01AL2EJ0000u` | Holzmarktstraße | Transport facility building |                    1 | 37.73 m² |

The source is the [ALKIS Berlin Gebäude WFS](https://daten.berlin.de/datensaetze/alkis-berlin-gebaude-wfs-728b368a),
published by the Senatsverwaltung für Stadtentwicklung, Bauen und Wohnen Berlin under
[Datenlizenz Deutschland – Zero – Version 2.0](https://www.govdata.de/dl-de/zero-2-0).
The service reported snapshot time `2026-12-12T13:32:22.125Z`. The two features were
selected from this response in ETRS89 / UTM zone 33N (EPSG:25833):

```text
https://gdi.berlin.de/services/wfs/alkis_gebaeude
  ?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=alkis_gebaeude:gebaeude
  &SRSNAME=EPSG:25833&OUTPUTFORMAT=application/json
  &BBOX=392000,5819000,393110,5820080,urn:ogc:def:crs:EPSG::25833
```

`building-footprints.geojson` keeps the geometries as published and retains
`uuid`, `namlag`, `bezgfk`, `aog` and `shape_area` under English labels. The
committed snapshot makes the exercise reproducible even when the WFS changes.
Its SHA-256 is `b1e44d33a83586c1388b80cd366e892a14a48edc91d070abf663e71e3765fdee`.
