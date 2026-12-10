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

| #   | Feature                                       | The model says         | Observed on site                             |
| --- | --------------------------------------------- | ---------------------- | -------------------------------------------- |
| 1   | Building part `DEBE3DHRvSUoxIfN`              | Roof type 9999 (other) | A gable roof: roof type **3100** (see below) |
| 2   | Building `DEBE01YYK000019h` (Landgericht)     | No number of storeys   | **5** storeys above ground                   |
| 3   | New: an annex in the court's second courtyard | Not in the model       | See below                                    |
| 4   | Building part `DEBE3DHRvSUoxIfN`              | No doors or windows    | A door and a window in its gable end         |
| 5   | Building part `DEBE3DHRvSUoxIfN`              | No texture             | A photo of its gable end (see below)         |

### 1. The part's roof

One gable roof over the whole part, its ridge running along the part's length, where the
model has a stepped roof of several surfaces. Eaves **20.3 m** and ridge **29.2 m** above the
ground. The walls and the footprint are as the model has them.

### 3. The courtyard annex

A one-storey annex, used by the court as an archive, stands in the long courtyard south of
the main wing. Measured with tape from the courtyard's walls:

- A rectangle **12.0 m** long and **6.0 m** deep, its long side parallel to the courtyard's
  south facade and **5.7 m** from it.
- Its west end **22.7 m** from the courtyard's west wall.
- Flat roof (roof type **1000**), **4.2 m** above the courtyard.
- Function as the court's: **31001_3015**.

Its outline was also measured with GNSS, [`annex.geojson`](annex.geojson) (the file's `height`
is the roof's); it agrees with the tape within 5 cm.

### 4. A door and a window in the part's gable end

The part's gable end towards the courtyard, its north-east wall, has a door at its base and a
window above it, both measured with tape, seen from the courtyard:

| Opening | From the wall's left end | Above the wall's base | Width     | Height    |
| ------- | ------------------------ | --------------------- | --------- | --------- |
| Door    | **1.5 m**                | On the base           | **1.2 m** | **2.4 m** |
| Window  | **1.5 m**                | **3.6 m**             | **1.2 m** | **1.8 m** |

The window stands right above the door: their sides line up.

### 5. A photo of the gable end

[`gable-end.jpg`](gable-end.jpg), 1200 × 1800 px, taken from the courtyard, low and to the
right of the wall's middle, so the wall leans away as in any photo taken from the ground. It
shows the gable end with its door and window. **The photo is constructed too**: rendered from
the model's wall as the survey describes it, plaster on the gable end, brick on its
neighbours, with a pinhole camera (focal length 1040 px, centre (600, 900)) 12.0 m out from
the wall, 1.2 m to the right of its middle and 1.6 m above its base, looking at a point 8 m up
it. From that camera `check.sql` knows where each corner of the wall is in the photo, and
measures how far the points matched in the editor are from it.

Codes are the AdV codes the Berlin data uses, without a code space.
