# Berlin's DGM1 under the case tile

The ground under the case's model: Berlin's official terrain model (ATKIS DGM, 1 m grid),
cut to the area of the LoD 2 tile `392_5819` and its buildings. It is real data, only cut and
converted, to drop on the 3D view as a terrain layer (roadmap R6, ADR-0021).

| Field    | Value                                                                                      |
| -------- | ------------------------------------------------------------------------------------------ |
| Source   | Senatsverwaltung für Stadtentwicklung, Bauen und Wohnen Berlin, ATKIS DGM (1m-Rasterweite) |
| Captured | Airborne laser scanning, 23 November to 4 December 2025                                    |
| Licence  | Datenlizenz Deutschland – Zero – Version 2.0 (dl-de/zero-2-0)                              |
| CRS      | ETRS89 / UTM zone 33N (EPSG:25833), heights DHHN2016 (EPSG:7837), both in the file         |
| Grid     | 1110 × 1080 cells of 1 m, west 392000, north 5820080; heights 26.78 to 40.00 m             |
| File     | `dgm1_392_5819.tif`, GeoTIFF, Deflate, 1.8 MB                                              |
| SHA-256  | `d97d4d26ee21b41fe9071ea11505f0cbcbbc43ff51c8dc9011f06e4bcf3dc875`                         |

Berlin's [download service metadata](https://gdi.berlin.de/geonetwork/geonetwork/api/records/fa02f9e1-a0df-3be1-b0aa-bc624c0c7ff5)
identifies the licence; see also the [licence text](https://www.govdata.de/dl-de/zero-2-0).

## How it was made

Berlin publishes the DGM in 2 × 2 km sheets of XYZ text (120 MB each). The case tile's
buildings, x 392000–393110 and y 5819000–5820080, lie on two sheets:

| Sheet           | Download                                                           | SHA-256                                                            |
| --------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `DGM1_392_5818` | `https://gdi.berlin.de/data/dgm1/atom/DGM1_392_5818.zip` (17.1 MB) | `694070c6e12c8b653168afe5e8c05c914ae4a0a81d338e652c8d000715921dce` |
| `DGM1_392_5820` | `https://gdi.berlin.de/data/dgm1/atom/DGM1_392_5820.zip` (18.2 MB) | `0d7809c249dab055fdefa5328587372213200bcdc4223379fb6c6af66e2e7504` |

Both downloaded on 2026-12-07 (published 2026-12-04), unzipped, and cut with GDAL 3.8.4. The
cut keeps every height as published: the cells are the sheets' own 1 m cells.

```bash
gdalwarp -s_srs EPSG:25833 -t_srs EPSG:25833 -te 392000 5819000 393110 5820080 -tr 1 1 \
  -r average -ot Float32 -co COMPRESS=DEFLATE -co PREDICTOR=3 -co ZLEVEL=9 -co TILED=YES \
  dgm1_33_392_5818_2_be_2025.xyz dgm1_33_392_5820_2_be_2025.xyz cut.tif
gdal_translate -a_srs EPSG:25833+7837 -co COMPRESS=DEFLATE -co PREDICTOR=3 -co ZLEVEL=9 \
  -co TILED=YES cut.tif dgm1_392_5819.tif
```

The file is committed, unlike the model, because the cut is ours: Berlin publishes no file
of this extent, and a cut made again with another GDAL may differ in its bytes. If Berlin
republishes the sheets, the case keeps this cut until someone makes a new one this way.
