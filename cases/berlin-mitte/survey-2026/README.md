# Survey of the Littenstraße court, 2026

**Constructed for the Berlin Mitte case.** The court and its model are real; these
observations are made up for training and must not be taken as facts about the building.

| Field    | Value                                                                    |
| -------- | ------------------------------------------------------------------------ |
| Kind     | Survey (site visit and tape measurement)                                 |
| Captured | 2026-11-20                                                               |
| Surveyor | Case survey team (fictional)                                             |
| CRS      | Footprint in WGS 84 (EPSG:4326, longitude and latitude, as GPS gives it) |
| Accuracy | 0.05 m horizontal                                                        |
| Licence  | Same as EPSq's repository                                                |

## Observations

| #   | Feature                                       | The model says         | Observed on site                 |
| --- | --------------------------------------------- | ---------------------- | -------------------------------- |
| 1   | Building part `DEBE3DHRvSUoxIfN`              | Roof type 9999 (other) | A gable roof: roof type **3100** |
| 2   | Building `DEBE01YYK000019h` (Landgericht)     | No number of storeys   | **5** storeys above ground       |
| 3   | New: an annex in the court's second courtyard | Not in the model       | See below                        |

### 3. The courtyard annex

A one-storey annex, used by the court as an archive, stands in the long courtyard south of
the main wing. Its outline was measured with GNSS: [`annex.geojson`](annex.geojson).

- Flat roof (roof type **1000**), **4.2 m** above the courtyard (the file's `height`).
- Function as the court's: **31001_3015**.

Codes are the AdV codes the Berlin data uses, without a code space.
