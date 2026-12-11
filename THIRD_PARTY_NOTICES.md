# Third-party licences and notices

This document records third-party material in EPSq and the licences declared for the exact
versions in the lockfile. It is not a licence for EPSq itself: see [LICENSE](LICENSE) and
the separate [Blender add-on licence](integrations/blender/epsq_export/LICENSE). Preserve
these notices when redistributing the corresponding material. Review the unresolved items
below before publication or distribution; a declaration in package metadata is not proof that
all components and notices of a package have been reviewed.

## Scope of the reviewed distributions

The Git repository, the EPSq web and server images, and the separately obtained 3DCityDB
images are different distributions. The production targets in `Dockerfile` build the EPSq
web and server images; they do not copy the citydb-tool image or the case download cache.
`cases/berlin-mitte/load.sh` obtains `3dcitydb/citydb-tool:1.4.1` separately and downloads
the two AdV XML files into `cases/berlin-mitte/.cache/`. Both `.gitignore` and `.dockerignore`
exclude that cache. The XML files and the reviewed Java archive names are also absent from
the Git history checked for this inventory.
The repository does contain references to the lists and individual example code values;
this distinction does not establish a licence for use of the downloaded lists or for any
other material. A release must be checked against its actual contents, including any
additional archives, database snapshots or images, rather than against this description
alone. In particular:

- The source release uses upstream downloads and excludes the AdV XMLs, snapshots containing
  their entries, and citydb-tool images and JARs. The case retains its upstream URLs and checksum
  checks.
- For an EPSq image built from these Dockerfile targets, retain the applicable web or server
  notices. Merely invoking an external image does not put its JARs into those targets.
- A release that includes a copy of the citydb-tool image also needs the ISO RELAX and
  jGridShift materials described below and a review of the rest of the image.
- The EPSq Desktop installers (`pnpm --filter @epsq/desktop dist`, ADR-0032) ship Electron
  45.7.0's Chromium and Node with Electron's `LICENSE` and `LICENSES.chromium.html`, which
  electron-builder copies into every build; the server's production modules listed under
  "Server distribution notices", bundled into the app's `lib/`; the web build with its
  `third-party-licenses.txt`; 3DCityDB's setup scripts from `packages/db/citydb` with their
  `LICENSE`; and EPSq's own `LICENSE` and this file among the app's resources. The Windows
  installer is made with NSIS, whose stub is under the zlib/libpng licence. Rolldown and
  electron-builder only build the installers and are not shipped. PostgreSQL and PostGIS are
  installed by the person, not shipped. Review the built artifacts before any desktop
  release.

## Material and provenance

- **3DCityDB v5.2.0 metadata fixture:** `packages/schema/fixtures/citydb-metadata.json`
  contains metadata exported from a 3DCityDB reference database. The upstream
  [v5.2.0 README](https://github.com/3dcitydb/3dcitydb/blob/v5.2.0/README.md) declares
  Apache-2.0; its [licence](https://github.com/3dcitydb/3dcitydb/blob/v5.2.0/LICENSE)
  is included in this repository as [LICENSE](LICENSE). The fixture is a structured export,
  not a copy of the complete database. Confirm any additional upstream notices applicable
  to the exact exported rows and their CityGML-derived content.
- **3DCityDB v5.2.0 setup scripts:** `packages/db/citydb/sql-scripts` is the
  `postgresql/sql-scripts` folder of the
  [3DCityDB 5.2.0 release archive](https://github.com/3dcitydb/3dcitydb/releases/download/v5.2.0/3dcitydb-5.2.0.zip)
  (SHA-256 `2bdd06dfaa152f6c763ac9f19856ed7700a7415aea67f4f2189fad539e39c6e1`), unchanged.
  Apache-2.0; the release's licence is beside it in `packages/db/citydb/LICENSE`, and the
  archive carries no NOTICE file. EPSq Desktop runs them to set up local projects.
- **Berlin LoD 2 buildings:** the model is downloaded for the case; the committed
  `packages/geometry/src/roof-correction.fixture.json` is derived from building part
  `DEBE3DHRvSUoxIfN`, and `cases/berlin-mitte/survey-2026/gable-end.jpg` is EPSq's own
  rendering of that part's gable end and its neighbours from the model's coordinates. Source: Senatsverwaltung für Stadtentwicklung, Bauen und Wohnen
  Berlin. Berlin's [LoD 2 dataset record](https://daten.berlin.de/datensaetze/3d-gebaudemodelle-im-level-of-detail-2-lod-2-3c7c49af)
  specifies [Datenlizenz Deutschland – Zero – Version 2.0](https://www.govdata.de/dl-de/zero-2-0).
  The download, checksum and context are recorded in [the case](cases/berlin-mitte/README.md).
- **Berlin DGM1 terrain:** `cases/berlin-mitte/dgm1/dgm1_392_5819.tif` is a cut and
  conversion of Berlin ATKIS DGM sheets. The [download service metadata](https://gdi.berlin.de/geonetwork/geonetwork/api/records/fa02f9e1-a0df-3be1-b0aa-bc624c0c7ff5)
  states Datenlizenz Deutschland Zero 2.0. The source, changes and checksums are recorded in
  [its README](cases/berlin-mitte/dgm1/README.md). Berlin's separate
  [Geobasisdaten Online terms](https://www.berlin.de/sen/stadt/stadtdaten/geoinformation/liegenschaftskataster/geobasisdaten-online/nutzungsbedingungen/)
  apply to that application and mention attribution for ATKIS; the case uses the public
  ATOM download service. The source records therefore address different channels; retain the
  service-specific evidence and verify any additional terms if the source channel changes.
- **Gallery:** `docs/images/` includes screenshots of the Berlin model and terrain as described
  in [the gallery notes](docs/images/README.md); the fictional survey is identified there.
  The icons in the screenshots and web bundle use Material Design Icons via `@mdi/js`; the
  [upstream licence](https://github.com/Templarian/MaterialDesign-JS/blob/master/LICENSE)
  distinguishes icons, fonts and code and refers to some icons' respective licences. The
  metadata in `@mdi/svg` 7.4.47 identifies an author for each of the 99 imported glyphs, but
  does not specify their individual origin licences. None is tagged as a brand or logo;
  the detailed evidence and remaining limitation are recorded below.
- **AdV code lists:** `cases/berlin-mitte/load.sh` downloads `BuildingFunctionTypeAdV.xml`
  and `RoofTypeTypeAdV.xml` from the GDI-DE repository, pinned by SHA-256. The files are not
  committed. Their terms have not been established from a source explicitly covering these
  files. AdV's [LoD2 validation plan](https://www.adv-online.de/AdV-Produkte/Standards-und-Produktblaetter/ZSHH/binarywriterservlet?imgUid=54d40ca8-b795-9291-5dd8-f761533daed3&uBasVariant=11111111-1111-1111-1111-111111111111)
  references the roof list and its [LoD1 product standard](https://sg.geodatenzentrum.de/web_public/gdz/dokumentation/deu/LoD1-DE_Produktstandard%20_fuer_3D-Gebaeudemodelle.pdf)
  references the building-function list. AdV's later [LoD1/LoD2 validation plan](https://www.adv-online.de/AdV-Produkte/Standards-und-Produktblaetter/ZSHH/binarywriterservlet?imgUid=b335b0ef-24b0-2915-dd8f-761533daed3f&uBasVariant=11111111-1111-1111-1111-111111111111#page=11)
  also identifies that exact XML as the complete list, but these references do not establish
  the licence for the XML files. The [GDI-DE Registry](https://reg.gdi-de.org/) describes public access to published
  items; access alone is not a licence grant. The two cached XML files match the checksums in
  the case README; a text search for licence, copyright and usage terms found no declaration
  in either file. On 2026-12-08 the directory indexes at
  [`schemas/adv/`](https://repository.gdi-de.org/schemas/adv/),
  [`schemas/adv/citygml/`](https://repository.gdi-de.org/schemas/adv/citygml/) and
  [`Codelisten/`](https://repository.gdi-de.org/schemas/adv/citygml/Codelisten/) contained
  no visible licence or usage statement. The separate [GeoInfoDok code-list register](https://registry.gdi-de.org/codelist/de.adv-online.gid)
  names AdV as owner and leaves its licence field blank. The AdV's
  [central distribution page](https://www.adv-online.de/de/zentrale-vertriebsstellen)
  describes model agreements for supplies by its distribution offices. The source of these
  specific downloads supplies no matching agreement. The current publication scope keeps the
  files and imported copies external. For any future reuse or redistribution that needs a
  licence determination, request the terms for the two exact URLs from the
  [AdV contact office](https://www.adv-online.de/de/kontakt).
- **Terrain test fixtures:** `packages/geometry/src/terrain-fixtures/grid.asc` contains a
  synthetic 7 × 5 plane. Its heights are `(345 + column - row) / 10` at zero-based indices,
  with one missing cell at column 2, row 2. A GDAL export to XYZ verifies all 35 cells in
  each of the five GeoTIFF fixtures against this formula. The integer LZW variant scales the
  valid heights by 100. Git introduced the six files together in `26700e1`. The real Berlin
  terrain is the separate DGM1 file documented above.
- **Compatibility cases:** `cases/compat.sh` downloads models from other producers into each
  case's `.cache/` (excluded by `.gitignore` and `.dockerignore`), pinned by SHA-256: OGC's
  CityGML 3.0 building examples, a 3DBAG tile and a PLATEAU mesh of Chiyoda, Tokyo, with
  sources in each case's README. They are used for local checks and are not committed or
  distributed. Their terms have not been reviewed for this inventory: the OGC examples state
  none beside them, and 3DBAG and PLATEAU publish their own. Only the URLs, checksums and
  figures counted from the files are in the repository.
- **External services:** WMS, WMTS, XYZ and 3D Tiles sources are chosen by users and remain
  subject to their own terms and attribution requirements. EPSq does not grant rights to them.

## Web distribution

The production Vite build generates `third-party-licenses.txt` alongside the web assets.
For the reviewed build it includes 3d-tiles-renderer 0.5.4, @mdi/js 7.4.47, earcut 3.2.4,
react 19.3.1, react-dom 19.3.1, scheduler 0.28.0, sql.js 1.17.0 and three 0.187.0,
with the licence text available in each package. sql.js also distributes a WebAssembly
asset; its README identifies SQLite as public domain. The build-generated file does not
establish the provenance of each glyph or every item embedded in a binary asset.

## Server distribution notices

The following texts are taken from the installed production packages selected by
`pnpm --filter @epsq/server --prod list --depth Infinity --json` on 2026-12-08. The
container must retain these notices when its packages change. `pg-types` and `pgpass`
contain their full MIT notices in their README files, rather than a separate licence file.

### @hono/node-server@2.1.11 (MIT)

Source: package `LICENSE`.

```text
MIT License

Copyright (c) 2022 - present, Yusuke Wada and Hono contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### earcut@3.2.4 (ISC)

Source: package `LICENSE`.

```text
ISC License

Copyright (c) 2026, Mapbox

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

### hono@4.13.23 (MIT)

Source: package `LICENSE`.

```text
MIT License

Copyright (c) 2021 - present, Yusuke Wada and Hono contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### pg-cloudflare@1.4.1 (MIT)

Source: package `LICENSE`.

```text
MIT License

Copyright (c) 2010 - 2021 Brian Carlson

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### pg-connection-string@2.14.1 (MIT)

Source: package `LICENSE`.

```text
The MIT License (MIT)

Copyright (c) 2014 Iced Development

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### pg-int8@1.0.1 (ISC)

Source: package `LICENSE`.

```text
Copyright © 2017, Charmander <~@charmander.me>

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED “AS IS” AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.
```

### pg-pool@3.14.0 (MIT)

Source: package `LICENSE`.

```text
MIT License

Copyright (c) 2017 Brian M. Carlson

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### pg-protocol@1.16.1 (MIT)

Source: package `LICENSE`.

```text
MIT License

Copyright (c) 2010 - 2021 Brian Carlson

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### pg-types@2.2.0 (MIT)

Source: package `README.md`.

```text
The MIT License (MIT)

Copyright (c) 2014 Brian M. Carlson

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

### pg@8.23.1 (MIT)

Source: package `LICENSE`.

```text
MIT License

Copyright (c) 2010 - 2021 Brian Carlson

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### pgpass@1.0.5 (MIT)

Source: package `README.md`.

```text
Copyright (c) 2013-2016 Hannes Hörl

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

### postgres-array@2.0.0 (MIT)

Source: package `license`.

```text
The MIT License (MIT)

Copyright (c) Ben Drucker <bvdrucker@gmail.com> (bendrucker.me)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

### postgres-bytea@1.0.1 (MIT)

Source: package `license`.

```text
The MIT License (MIT)

Copyright (c) Ben Drucker <bvdrucker@gmail.com> (bendrucker.me)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

### postgres-date@1.0.7 (MIT)

Source: package `license`.

```text
The MIT License (MIT)

Copyright (c) Ben Drucker <bvdrucker@gmail.com> (bendrucker.me)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

### postgres-interval@1.2.0 (MIT)

Source: package `license`.

```text
The MIT License (MIT)

Copyright (c) Ben Drucker <bvdrucker@gmail.com> (bendrucker.me)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

### split2@4.2.0 (ISC)

Source: package `LICENSE`.

```text
Copyright (c) 2014-2018, Matteo Collina <hello@matteocollina.com>

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR
IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

### xtend@4.0.2 (MIT)

Source: package `LICENSE`.

```text
The MIT License (MIT)
Copyright (c) 2012-2014 Raynos.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## Locked npm dependencies

Inventory of package/version entries from both documents in `pnpm-lock.yaml`, checked
2026-12-11. Expressions are copied from installed package metadata or, for packages not
installed on the audit host, from the exact npm registry version. `Local` does not mean the
package is in a production artifact; platform, development and optional dependencies are
included. Package contents, nested assets, notices and licence compatibility still need
review where applicable. Registry metadata: `https://registry.npmjs.org/<package>/<version>`.

Lockfile SHA-256: `d3c93ca73fe122e2ced7f1b414ceaf1b082fe89a9439a57748e439068ff14527`.

| Package                                 | Version         | Declared licence          | Metadata |
| --------------------------------------- | --------------- | ------------------------- | -------- |
| `3d-tiles-renderer`                     | `0.5.4`         | `Apache-2.0`              | Local    |
| `@biomejs/biome`                        | `2.6.9`         | `MIT OR Apache-2.0`       | Local    |
| `@biomejs/cli-android-arm64`            | `2.6.9`         | `MIT OR Apache-2.0`       | Registry |
| `@biomejs/cli-android-x64`              | `2.6.9`         | `MIT OR Apache-2.0`       | Registry |
| `@biomejs/cli-darwin-arm64`             | `2.6.9`         | `MIT OR Apache-2.0`       | Local    |
| `@biomejs/cli-darwin-x64`               | `2.6.9`         | `MIT OR Apache-2.0`       | Registry |
| `@biomejs/cli-linux-arm64-musl`         | `2.6.9`         | `MIT OR Apache-2.0`       | Registry |
| `@biomejs/cli-linux-arm64`              | `2.6.9`         | `MIT OR Apache-2.0`       | Registry |
| `@biomejs/cli-linux-x64-musl`           | `2.6.9`         | `MIT OR Apache-2.0`       | Registry |
| `@biomejs/cli-linux-x64`                | `2.6.9`         | `MIT OR Apache-2.0`       | Registry |
| `@biomejs/cli-win32-arm64`              | `2.6.9`         | `MIT OR Apache-2.0`       | Registry |
| `@biomejs/cli-win32-x64`                | `2.6.9`         | `MIT OR Apache-2.0`       | Registry |
| `@cesium/core`                          | `0.1.3`         | `Apache-2.0`              | Local    |
| `@cesium/engine`                        | `26.7.0`        | `Apache-2.0`              | Local    |
| `@cesium/gltf`                          | `0.2.1`         | `Apache-2.0`              | Local    |
| `@cesium/wasm-splats`                   | `0.1.0-alpha.2` | `Apache-2.0`              | Local    |
| `@cesium/widgets`                       | `16.3.3`        | `Apache-2.0`              | Local    |
| `@dimforge/rapier3d-compat`             | `0.12.0`        | `Apache-2.0`              | Local    |
| `@electric-sql/pglite`                  | `0.6.1`         | `Apache-2.0`              | Local    |
| `@electron/asar`                        | `3.4.1`         | `MIT`                     | Local    |
| `@electron/fuses`                       | `1.8.0`         | `MIT`                     | Local    |
| `@electron/get`                         | `3.1.0`         | `MIT`                     | Local    |
| `@electron/notarize`                    | `2.5.0`         | `MIT`                     | Local    |
| `@electron/osx-sign`                    | `1.3.3`         | `BSD-2-Clause`            | Local    |
| `@electron/rebuild`                     | `4.2.1`         | `MIT`                     | Local    |
| `@electron/universal`                   | `2.0.3`         | `MIT`                     | Local    |
| `@electron/windows-sign`                | `1.2.2`         | `BSD-2-Clause`            | Local    |
| `@isaacs/fs-minipass`                   | `4.0.1`         | `ISC`                     | Local    |
| `@malept/cross-spawn-promise`           | `2.0.0`         | `Apache-2.0`              | Local    |
| `@malept/flatpak-bundler`               | `0.4.0`         | `MIT`                     | Local    |
| `@noble/hashes`                         | `1.8.0`         | `MIT`                     | Local    |
| `@noble/hashes`                         | `1.8.2`         | `MIT`                     | Local    |
| `@peculiar/asn1-schema`                 | `2.11.1`        | `MIT`                     | Local    |
| `@peculiar/json-schema`                 | `1.1.12`        | `MIT`                     | Local    |
| `@peculiar/utils`                       | `2.0.3`         | `MIT`                     | Local    |
| `@peculiar/webcrypto`                   | `1.7.2`         | `MIT`                     | Local    |
| `@sindresorhus/is`                      | `4.6.0`         | `MIT`                     | Local    |
| `@szmarczak/http-timer`                 | `4.0.6`         | `MIT`                     | Local    |
| `@types/cacheable-request`              | `6.0.3`         | `MIT`                     | Local    |
| `@types/debug`                          | `4.1.13`        | `MIT`                     | Local    |
| `@types/fs-extra`                       | `9.0.13`        | `MIT`                     | Local    |
| `@types/http-cache-semantics`           | `4.2.0`         | `MIT`                     | Local    |
| `@types/keyv`                           | `3.1.4`         | `MIT`                     | Local    |
| `@types/ms`                             | `2.1.0`         | `MIT`                     | Local    |
| `@types/responselike`                   | `1.0.3`         | `MIT`                     | Local    |
| `@xmldom/xmldom`                        | `0.8.15`        | `MIT`                     | Local    |
| `abbrev`                                | `4.0.0`         | `ISC`                     | Local    |
| `agent-base`                            | `7.1.4`         | `MIT`                     | Local    |
| `ajv`                                   | `8.20.0`        | `MIT`                     | Local    |
| `ansi-regex`                            | `5.0.1`         | `MIT`                     | Local    |
| `ansi-styles`                           | `4.3.0`         | `MIT`                     | Local    |
| `app-builder-lib`                       | `26.18.0`       | `MIT`                     | Local    |
| `argparse`                              | `2.0.1`         | `Python-2.0`              | Local    |
| `asn1js`                                | `3.1.0`         | `BSD-3-Clause`            | Local    |
| `async`                                 | `3.2.6`         | `MIT`                     | Local    |
| `async-exit-hook`                       | `2.0.1`         | `MIT`                     | Local    |
| `asynckit`                              | `0.4.0`         | `MIT`                     | Local    |
| `at-least-node`                         | `1.0.0`         | `ISC`                     | Local    |
| `aws4`                                  | `1.13.2`        | `MIT`                     | Local    |
| `balanced-match`                        | `1.0.2`         | `MIT`                     | Local    |
| `balanced-match`                        | `4.0.4`         | `MIT`                     | Local    |
| `base64-js`                             | `1.5.1`         | `MIT`                     | Local    |
| `bluebird`                              | `3.7.2`         | `MIT`                     | Local    |
| `boolean`                               | `3.2.0`         | `MIT`                     | Local    |
| `brace-expansion`                       | `1.1.22`        | `MIT`                     | Local    |
| `brace-expansion`                       | `2.1.8`         | `MIT`                     | Local    |
| `brace-expansion`                       | `5.1.4`         | `MIT`                     | Local    |
| `buffer-from`                           | `1.1.2`         | `MIT`                     | Local    |
| `builder-util`                          | `26.16.0`       | `MIT`                     | Local    |
| `builder-util-runtime`                  | `9.7.0`         | `MIT`                     | Local    |
| `bytestreamjs`                          | `2.0.1`         | `BSD-3-Clause`            | Local    |
| `cacheable-lookup`                      | `5.0.4`         | `MIT`                     | Local    |
| `cacheable-request`                     | `7.0.4`         | `MIT`                     | Local    |
| `call-bind-apply-helpers`               | `1.0.2`         | `MIT`                     | Local    |
| `chalk`                                 | `4.1.2`         | `MIT`                     | Local    |
| `chownr`                                | `3.0.0`         | `BlueOak-1.0.0`           | Local    |
| `chromium-pickle-js`                    | `0.2.0`         | `MIT`                     | Local    |
| `ci-info`                               | `4.3.1`         | `MIT`                     | Local    |
| `ci-info`                               | `4.5.0`         | `MIT`                     | Local    |
| `cliui`                                 | `8.0.1`         | `ISC`                     | Local    |
| `clone-response`                        | `1.0.3`         | `MIT`                     | Local    |
| `color-convert`                         | `2.0.1`         | `MIT`                     | Local    |
| `color-name`                            | `1.1.4`         | `MIT`                     | Local    |
| `combined-stream`                       | `1.0.8`         | `MIT`                     | Local    |
| `commander`                             | `5.1.0`         | `MIT`                     | Local    |
| `commander`                             | `9.5.0`         | `MIT`                     | Local    |
| `compare-version`                       | `0.1.2`         | `MIT`                     | Local    |
| `concat-map`                            | `0.0.1`         | `MIT`                     | Local    |
| `core-util-is`                          | `1.0.3`         | `MIT`                     | Local    |
| `cross-dirname`                         | `0.1.0`         | `MIT`                     | Local    |
| `cross-spawn`                           | `7.1.2`         | `MIT`                     | Local    |
| `decompress-response`                   | `6.0.0`         | `MIT`                     | Local    |
| `defer-to-connect`                      | `2.0.1`         | `MIT`                     | Local    |
| `define-data-property`                  | `1.1.4`         | `MIT`                     | Local    |
| `define-properties`                     | `1.2.1`         | `MIT`                     | Local    |
| `delayed-stream`                        | `1.0.0`         | `MIT`                     | Local    |
| `detect-node`                           | `2.1.0`         | `MIT`                     | Local    |
| `dir-compare`                           | `4.2.0`         | `MIT`                     | Local    |
| `dmg-builder`                           | `26.18.0`       | `MIT`                     | Local    |
| `dotenv`                                | `16.6.1`        | `BSD-2-Clause`            | Local    |
| `dotenv-expand`                         | `11.0.7`        | `BSD-2-Clause`            | Local    |
| `dunder-proto`                          | `1.0.1`         | `MIT`                     | Local    |
| `duplexer2`                             | `0.1.4`         | `BSD-3-Clause`            | Local    |
| `ejs`                                   | `3.1.10`        | `Apache-2.0`              | Local    |
| `electron`                              | `45.7.0`        | `MIT`                     | Local    |
| `@electron-internal/extract-zip`        | `1.0.11`        | `MIT`                     | Local    |
| `@electron/get`                         | `5.1.0`         | `MIT`                     | Local    |
| `electron-builder`                      | `26.18.0`       | `MIT`                     | Local    |
| `electron-builder-squirrel-windows`     | `26.18.0`       | `MIT`                     | Local    |
| `electron-publish`                      | `26.18.0`       | `MIT`                     | Local    |
| `electron-winstaller`                   | `5.4.0`         | `MIT`                     | Local    |
| `emoji-regex`                           | `8.0.0`         | `MIT`                     | Local    |
| `end-of-stream`                         | `1.4.5`         | `MIT`                     | Local    |
| `env-paths`                             | `2.2.1`         | `MIT`                     | Local    |
| `env-paths`                             | `3.0.0`         | `MIT`                     | Local    |
| `@hono/node-server`                     | `2.1.11`        | `MIT`                     | Local    |
| `@jridgewell/resolve-uri`               | `3.1.3`         | `MIT`                     | Local    |
| `@jridgewell/sourcemap-codec`           | `1.6.0`         | `MIT`                     | Local    |
| `@jridgewell/trace-mapping`             | `0.3.31`        | `MIT`                     | Local    |
| `@mapbox/point-geometry`                | `1.1.0`         | `ISC`                     | Local    |
| `@mapbox/vector-tile`                   | `2.0.5`         | `BSD-3-Clause`            | Local    |
| `@mdi/js`                               | `7.4.47`        | `Apache-2.0`              | Local    |
| `@oxc-project/types`                    | `0.160.0`       | `MIT`                     | Local    |
| `@pnpm/exe.android-arm64`               | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.android-x64`                 | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.darwin-arm64`                | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.darwin-x64`                  | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.freebsd-x64`                 | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.linux-arm64-musl`            | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.linux-arm64`                 | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.linux-loong64`               | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.linux-ppc64`                 | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.linux-riscv64`               | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.linux-s390x`                 | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.linux-x64-musl`              | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.linux-x64`                   | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.netbsd-x64`                  | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.win32-arm64`                 | `12.26.0`       | `MIT`                     | Registry |
| `@pnpm/exe.win32-x64`                   | `12.26.0`       | `MIT`                     | Registry |
| `err-code`                              | `2.0.3`         | `MIT`                     | Local    |
| `es-define-property`                    | `1.0.1`         | `MIT`                     | Local    |
| `es-errors`                             | `1.3.0`         | `MIT`                     | Local    |
| `es-object-atoms`                       | `1.1.2`         | `MIT`                     | Local    |
| `es-set-tostringtag`                    | `2.1.0`         | `MIT`                     | Local    |
| `es6-error`                             | `4.1.1`         | `MIT`                     | Local    |
| `escalade`                              | `3.2.0`         | `MIT`                     | Local    |
| `escape-string-regexp`                  | `4.0.0`         | `MIT`                     | Local    |
| `exponential-backoff`                   | `3.1.3`         | `Apache-2.0`              | Local    |
| `fast-deep-equal`                       | `3.1.3`         | `MIT`                     | Local    |
| `fast-uri`                              | `3.1.9`         | `BSD-3-Clause`            | Local    |
| `filelist`                              | `1.0.6`         | `Apache-2.0`              | Local    |
| `form-data`                             | `4.0.7`         | `MIT`                     | Local    |
| `fs-extra`                              | `10.1.0`        | `MIT`                     | Local    |
| `fs-extra`                              | `11.3.1`        | `MIT`                     | Local    |
| `fs-extra`                              | `11.4.1`        | `MIT`                     | Local    |
| `fs-extra`                              | `7.0.1`         | `MIT`                     | Local    |
| `fs-extra`                              | `8.1.0`         | `MIT`                     | Local    |
| `fs-extra`                              | `9.1.0`         | `MIT`                     | Local    |
| `fs.realpath`                           | `1.0.0`         | `ISC`                     | Local    |
| `function-bind`                         | `1.1.2`         | `MIT`                     | Local    |
| `get-caller-file`                       | `2.0.5`         | `ISC`                     | Local    |
| `get-intrinsic`                         | `1.3.0`         | `MIT`                     | Local    |
| `get-proto`                             | `1.0.1`         | `MIT`                     | Local    |
| `get-stream`                            | `5.2.0`         | `MIT`                     | Local    |
| `glob`                                  | `7.2.3`         | `ISC`                     | Local    |
| `global-agent`                          | `3.0.0`         | `BSD-3-Clause`            | Local    |
| `globalthis`                            | `1.0.4`         | `MIT`                     | Local    |
| `gopd`                                  | `1.2.0`         | `MIT`                     | Local    |
| `got`                                   | `11.8.6`        | `MIT`                     | Local    |
| `has-flag`                              | `4.0.0`         | `MIT`                     | Local    |
| `has-property-descriptors`              | `1.0.2`         | `MIT`                     | Local    |
| `has-symbols`                           | `1.1.0`         | `MIT`                     | Local    |
| `has-tostringtag`                       | `1.0.2`         | `MIT`                     | Local    |
| `hasown`                                | `2.0.4`         | `MIT`                     | Local    |
| `hosted-git-info`                       | `4.1.0`         | `ISC`                     | Local    |
| `http-cache-semantics`                  | `4.3.0`         | `BSD-2-Clause`            | Local    |
| `http-proxy-agent`                      | `7.0.2`         | `MIT`                     | Local    |
| `http2-wrapper`                         | `1.0.3`         | `MIT`                     | Local    |
| `https-proxy-agent`                     | `7.0.6`         | `MIT`                     | Local    |
| `inflight`                              | `1.0.6`         | `ISC`                     | Local    |
| `inherits`                              | `2.0.4`         | `ISC`                     | Local    |
| `is-fullwidth-code-point`               | `3.0.0`         | `MIT`                     | Local    |
| `isarray`                               | `1.0.0`         | `MIT`                     | Local    |
| `isbinaryfile`                          | `4.0.10`        | `MIT`                     | Local    |
| `isbinaryfile`                          | `5.0.7`         | `MIT`                     | Local    |
| `isexe`                                 | `2.0.0`         | `ISC`                     | Local    |
| `isexe`                                 | `3.1.5`         | `BlueOak-1.0.0`           | Local    |
| `isexe`                                 | `4.0.0`         | `BlueOak-1.0.0`           | Local    |
| `jake`                                  | `10.9.4`        | `Apache-2.0`              | Local    |
| `jiti`                                  | `2.7.0`         | `MIT`                     | Local    |
| `js-yaml`                               | `4.3.3`         | `MIT`                     | Local    |
| `json-buffer`                           | `3.0.1`         | `MIT`                     | Local    |
| `json-schema-traverse`                  | `1.0.0`         | `MIT`                     | Local    |
| `json-stringify-safe`                   | `5.0.1`         | `ISC`                     | Local    |
| `json5`                                 | `2.2.3`         | `MIT`                     | Local    |
| `jsonfile`                              | `4.0.0`         | `MIT`                     | Local    |
| `jsonfile`                              | `6.2.1`         | `MIT`                     | Local    |
| `keyv`                                  | `4.5.4`         | `MIT`                     | Local    |
| `lazy-val`                              | `1.0.5`         | `MIT`                     | Local    |
| `lodash`                                | `4.18.1`        | `MIT`                     | Local    |
| `lowercase-keys`                        | `2.0.0`         | `MIT`                     | Local    |
| `lru-cache`                             | `6.0.0`         | `ISC`                     | Local    |
| `matcher`                               | `3.0.0`         | `MIT`                     | Local    |
| `math-intrinsics`                       | `1.1.0`         | `MIT`                     | Local    |
| `mime`                                  | `2.6.0`         | `MIT`                     | Local    |
| `mime-db`                               | `1.52.0`        | `MIT`                     | Local    |
| `mime-types`                            | `2.1.35`        | `MIT`                     | Local    |
| `mimic-response`                        | `1.0.1`         | `MIT`                     | Local    |
| `mimic-response`                        | `3.1.0`         | `MIT`                     | Local    |
| `minimatch`                             | `10.2.6`        | `BlueOak-1.0.0`           | Local    |
| `minimatch`                             | `3.1.5`         | `ISC`                     | Local    |
| `minimatch`                             | `5.1.9`         | `ISC`                     | Local    |
| `minimatch`                             | `9.0.9`         | `ISC`                     | Local    |
| `minimist`                              | `1.2.8`         | `MIT`                     | Local    |
| `minipass`                              | `7.1.3`         | `BlueOak-1.0.0`           | Local    |
| `minizlib`                              | `3.1.0`         | `MIT`                     | Local    |
| `mkdirp`                                | `0.5.6`         | `MIT`                     | Local    |
| `node-abi`                              | `4.43.0`        | `MIT`                     | Local    |
| `node-api-version`                      | `0.2.1`         | `MIT`                     | Local    |
| `node-gyp`                              | `12.4.0`        | `MIT`                     | Local    |
| `node-int64`                            | `0.4.0`         | `MIT`                     | Local    |
| `nopt`                                  | `9.0.0`         | `ISC`                     | Local    |
| `normalize-url`                         | `6.1.0`         | `MIT`                     | Local    |
| `object-keys`                           | `1.1.1`         | `MIT`                     | Local    |
| `once`                                  | `1.4.0`         | `ISC`                     | Local    |
| `p-cancelable`                          | `2.1.1`         | `MIT`                     | Local    |
| `p-limit`                               | `3.1.0`         | `MIT`                     | Local    |
| `path-is-absolute`                      | `1.0.1`         | `MIT`                     | Local    |
| `path-key`                              | `3.1.1`         | `MIT`                     | Local    |
| `pe-library`                            | `0.4.1`         | `MIT`                     | Local    |
| `pkijs`                                 | `3.4.3`         | `BSD-3-Clause`            | Local    |
| `plist`                                 | `3.1.0`         | `MIT`                     | Local    |
| `postject`                              | `1.0.0-alpha.6` | `MIT`                     | Local    |
| `proc-log`                              | `6.1.0`         | `ISC`                     | Local    |
| `process-nextick-args`                  | `2.0.1`         | `MIT`                     | Local    |
| `progress`                              | `2.0.3`         | `MIT`                     | Local    |
| `@rolldown/binding-android-arm-eabi`    | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-android-arm64`       | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-darwin-arm64`        | `1.3.4`         | `MIT`                     | Local    |
| `@rolldown/binding-darwin-x64`          | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-freebsd-x64`         | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-linux-arm-gnueabihf` | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-linux-arm64-gnu`     | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-linux-arm64-musl`    | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-linux-ppc64-gnu`     | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-linux-s390x-gnu`     | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-linux-x64-gnu`       | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-linux-x64-musl`      | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-openharmony-arm64`   | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-wasm32-wasi`         | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-win32-arm64-msvc`    | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/binding-win32-x64-msvc`      | `1.3.4`         | `MIT`                     | Registry |
| `@rolldown/pluginutils`                 | `1.1.1`         | `MIT`                     | Local    |
| `@spz-loader/core`                      | `0.3.1`         | `Apache-2.0`              | Local    |
| `promise-retry`                         | `2.0.1`         | `MIT`                     | Local    |
| `proper-lockfile`                       | `4.1.2`         | `MIT`                     | Local    |
| `pump`                                  | `3.0.4`         | `MIT`                     | Local    |
| `pvtsutils`                             | `1.3.6`         | `MIT`                     | Local    |
| `pvutils`                               | `1.2.0`         | `MIT`                     | Local    |
| `quick-lru`                             | `5.1.1`         | `MIT`                     | Local    |
| `read-binary-file-arch`                 | `1.0.6`         | `MIT`                     | Local    |
| `readable-stream`                       | `2.3.8`         | `MIT`                     | Local    |
| `require-directory`                     | `2.1.1`         | `MIT`                     | Local    |
| `require-from-string`                   | `2.0.2`         | `MIT`                     | Local    |
| `resedit`                               | `1.7.2`         | `MIT`                     | Local    |
| `resolve-alpn`                          | `1.2.1`         | `MIT`                     | Local    |
| `responselike`                          | `2.0.1`         | `MIT`                     | Local    |
| `retry`                                 | `0.12.0`        | `MIT`                     | Local    |
| `rimraf`                                | `2.6.3`         | `ISC`                     | Local    |
| `roarr`                                 | `2.15.4`        | `BSD-3-Clause`            | Local    |
| `safe-buffer`                           | `5.1.2`         | `MIT`                     | Local    |
| `sanitize-filename`                     | `1.6.5`         | `WTFPL OR ISC`            | Local    |
| `sax`                                   | `1.6.1`         | `BlueOak-1.0.0`           | Local    |
| `semver`                                | `5.7.3`         | `ISC`                     | Local    |
| `semver`                                | `6.3.2`         | `ISC`                     | Local    |
| `semver`                                | `7.7.4`         | `ISC`                     | Local    |
| `semver-compare`                        | `1.0.0`         | `MIT`                     | Local    |
| `serialize-error`                       | `7.0.1`         | `MIT`                     | Local    |
| `shebang-command`                       | `2.0.0`         | `MIT`                     | Local    |
| `shebang-regex`                         | `3.0.0`         | `MIT`                     | Local    |
| `signal-exit`                           | `3.0.7`         | `ISC`                     | Local    |
| `simple-update-notifier`                | `2.0.0`         | `MIT`                     | Local    |
| `source-map`                            | `0.6.1`         | `BSD-3-Clause`            | Local    |
| `source-map-support`                    | `0.5.21`        | `MIT`                     | Local    |
| `sprintf-js`                            | `1.1.3`         | `BSD-3-Clause`            | Local    |
| `stat-mode`                             | `1.0.0`         | `MIT`                     | Local    |
| `string-width`                          | `4.2.3`         | `MIT`                     | Local    |
| `string_decoder`                        | `1.1.1`         | `MIT`                     | Local    |
| `strip-ansi`                            | `6.0.1`         | `MIT`                     | Local    |
| `sumchecker`                            | `3.0.1`         | `Apache-2.0`              | Local    |
| `@tweenjs/tween.js`                     | `23.1.3`        | `MIT`                     | Local    |
| `@tweenjs/tween.js`                     | `25.0.0`        | `MIT`                     | Local    |
| `@types/chai`                           | `5.2.3`         | `MIT`                     | Local    |
| `@types/deep-eql`                       | `4.0.2`         | `MIT`                     | Local    |
| `@types/estree`                         | `1.0.11`        | `MIT`                     | Local    |
| `@types/geojson`                        | `7946.0.16`     | `MIT`                     | Local    |
| `@types/node`                           | `22.20.7`       | `MIT`                     | Local    |
| `@types/node`                           | `24.19.5`       | `MIT`                     | Local    |
| `@types/pg`                             | `8.23.1`        | `MIT`                     | Local    |
| `@types/react-dom`                      | `19.3.0`        | `MIT`                     | Local    |
| `@types/react`                          | `19.3.3`        | `MIT`                     | Local    |
| `@types/stats.js`                       | `0.17.4`        | `MIT`                     | Local    |
| `@types/three`                          | `0.187.0`       | `MIT`                     | Local    |
| `@types/trusted-types`                  | `2.0.7`         | `MIT`                     | Local    |
| `@types/webxr`                          | `0.5.24`        | `MIT`                     | Local    |
| `@typescript/typescript-aix-ppc64`      | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-darwin-arm64`   | `7.0.2`         | `Apache-2.0`              | Local    |
| `@typescript/typescript-darwin-x64`     | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-freebsd-arm64`  | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-freebsd-x64`    | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-linux-arm64`    | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-linux-arm`      | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-linux-loong64`  | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-linux-mips64el` | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-linux-ppc64`    | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-linux-riscv64`  | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-linux-s390x`    | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-linux-x64`      | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-netbsd-arm64`   | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-netbsd-x64`     | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-openbsd-arm64`  | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-openbsd-x64`    | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-sunos-x64`      | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-win32-arm64`    | `7.0.2`         | `Apache-2.0`              | Registry |
| `@typescript/typescript-win32-x64`      | `7.0.2`         | `Apache-2.0`              | Registry |
| `supports-color`                        | `7.2.0`         | `MIT`                     | Local    |
| `tar`                                   | `7.5.24`        | `BlueOak-1.0.0`           | Local    |
| `temp`                                  | `0.9.4`         | `MIT`                     | Local    |
| `temp-file`                             | `3.4.0`         | `MIT`                     | Local    |
| `tiny-async-pool`                       | `1.3.0`         | `MIT`                     | Local    |
| `tmp`                                   | `0.2.7`         | `MIT`                     | Local    |
| `tmp-promise`                           | `3.0.3`         | `MIT`                     | Local    |
| `truncate-utf8-bytes`                   | `1.0.2`         | `WTFPL`                   | Local    |
| `type-fest`                             | `0.13.1`        | `(MIT OR CC0-1.0)`        | Local    |
| `undici`                                | `6.29.2`        | `MIT`                     | Local    |
| `undici`                                | `7.30.5`        | `MIT`                     | Local    |
| `undici-types`                          | `7.24.6`        | `MIT`                     | Local    |
| `@vitejs/plugin-react`                  | `6.3.1`         | `MIT`                     | Local    |
| `@vitest/mocker`                        | `5.1.2`         | `MIT`                     | Local    |
| `@vitest/spy`                           | `5.1.2`         | `MIT`                     | Local    |
| `@zip.js/zip.js`                        | `2.25.1`        | `BSD-3-Clause`            | Local    |
| `assertion-error`                       | `2.0.1`         | `MIT`                     | Local    |
| `autolinker`                            | `4.1.5`         | `MIT`                     | Local    |
| `bitmap-sdf`                            | `1.0.4`         | `MIT`                     | Local    |
| `cesium`                                | `1.148.1`       | `Apache-2.0`              | Local    |
| `chai`                                  | `6.3.0`         | `MIT`                     | Local    |
| `commander`                             | `2.20.3`        | `MIT`                     | Local    |
| `csstype`                               | `3.2.4`         | `MIT`                     | Local    |
| `detect-libc`                           | `2.1.2`         | `Apache-2.0`              | Local    |
| `dompurify`                             | `3.5.1`         | `(MPL-2.0 OR Apache-2.0)` | Local    |
| `draco3d`                               | `1.5.9`         | `Apache-2.0`              | Local    |
| `earcut`                                | `3.0.2`         | `ISC`                     | Local    |
| `earcut`                                | `3.2.4`         | `ISC`                     | Local    |
| `es-module-lexer`                       | `2.3.2`         | `MIT`                     | Local    |
| `estree-walker`                         | `3.0.3`         | `MIT`                     | Local    |
| `expect-type`                           | `1.4.0`         | `Apache-2.0`              | Local    |
| `fdir`                                  | `6.5.0`         | `MIT`                     | Local    |
| `fflate`                                | `0.8.3`         | `MIT`                     | Local    |
| `fsevents`                              | `2.3.3`         | `MIT`                     | Local    |
| `grapheme-splitter`                     | `1.0.4`         | `MIT`                     | Local    |
| `hono`                                  | `4.13.23`       | `MIT`                     | Local    |
| `jsep`                                  | `1.6.0`         | `MIT`                     | Local    |
| `kdbush`                                | `4.1.0`         | `ISC`                     | Local    |
| `ktx-parse`                             | `2.0.0`         | `MIT`                     | Local    |
| `lerc`                                  | `2.0.0`         | `Apache-2.0`              | Local    |
| `lightningcss-android-arm64`            | `1.33.0`        | `MPL-2.0`                 | Registry |
| `lightningcss-darwin-arm64`             | `1.33.0`        | `MPL-2.0`                 | Local    |
| `lightningcss-darwin-x64`               | `1.33.0`        | `MPL-2.0`                 | Registry |
| `lightningcss-freebsd-x64`              | `1.33.0`        | `MPL-2.0`                 | Registry |
| `lightningcss-linux-arm-gnueabihf`      | `1.33.0`        | `MPL-2.0`                 | Registry |
| `lightningcss-linux-arm64-gnu`          | `1.33.0`        | `MPL-2.0`                 | Registry |
| `lightningcss-linux-arm64-musl`         | `1.33.0`        | `MPL-2.0`                 | Registry |
| `lightningcss-linux-x64-gnu`            | `1.33.0`        | `MPL-2.0`                 | Registry |
| `lightningcss-linux-x64-musl`           | `1.33.0`        | `MPL-2.0`                 | Registry |
| `lightningcss-win32-arm64-msvc`         | `1.33.0`        | `MPL-2.0`                 | Registry |
| `lightningcss-win32-x64-msvc`           | `1.33.0`        | `MPL-2.0`                 | Registry |
| `lightningcss`                          | `1.33.0`        | `MPL-2.0`                 | Local    |
| `long`                                  | `5.3.2`         | `Apache-2.0`              | Local    |
| `magic-string`                          | `1.4.5`         | `MIT`                     | Local    |
| `mersenne-twister`                      | `1.1.0`         | `MIT`                     | Local    |
| `meshoptimizer`                         | `1.1.1`         | `MIT`                     | Local    |
| `meshoptimizer`                         | `1.3.0`         | `MIT`                     | Local    |
| `nanoid`                                | `3.3.20`        | `MIT`                     | Local    |
| `napi-windows-process-start-time`       | `0.1.0`         | `MIT`                     | Registry |
| `nosleep.js`                            | `0.12.0`        | `MIT`                     | Local    |
| `obug`                                  | `3.0.0`         | `MIT`                     | Local    |
| `pako`                                  | `3.0.3`         | `(MIT AND Zlib)`          | Local    |
| `pbf`                                   | `4.0.2`         | `BSD-3-Clause`            | Local    |
| `pg-cloudflare`                         | `1.4.1`         | `MIT`                     | Local    |
| `pg-connection-string`                  | `2.14.1`        | `MIT`                     | Local    |
| `pg-int8`                               | `1.0.1`         | `ISC`                     | Local    |
| `pg-pool`                               | `3.14.0`        | `MIT`                     | Local    |
| `pg-protocol`                           | `1.16.1`        | `MIT`                     | Local    |
| `pg-types`                              | `2.2.0`         | `MIT`                     | Local    |
| `pg`                                    | `8.23.1`        | `MIT`                     | Local    |
| `pgpass`                                | `1.0.5`         | `MIT`                     | Local    |
| `picocolors`                            | `1.1.1`         | `ISC`                     | Local    |
| `picomatch`                             | `4.0.7`         | `MIT`                     | Local    |
| `pmtiles`                               | `4.5.0`         | `BSD-3-Clause`            | Local    |
| `pnpm`                                  | `12.26.0`       | `MIT`                     | Registry |
| `postcss`                               | `8.5.34`        | `MIT`                     | Local    |
| `postgres-array`                        | `2.0.0`         | `MIT`                     | Local    |
| `postgres-bytea`                        | `1.0.1`         | `MIT`                     | Local    |
| `postgres-date`                         | `1.0.7`         | `MIT`                     | Local    |
| `postgres-interval`                     | `1.2.0`         | `MIT`                     | Local    |
| `protobufjs`                            | `8.8.1`         | `BSD-3-Clause`            | Local    |
| `protocol-buffers-schema`               | `3.6.1`         | `MIT`                     | Local    |
| `quickselect`                           | `3.0.0`         | `ISC`                     | Local    |
| `rbush`                                 | `4.0.1`         | `MIT`                     | Local    |
| `react-dom`                             | `19.3.1`        | `MIT`                     | Local    |
| `react`                                 | `19.3.1`        | `MIT`                     | Local    |
| `resolve-protobuf-schema`               | `2.1.0`         | `MIT`                     | Local    |
| `rolldown`                              | `1.3.4`         | `MIT`                     | Local    |
| `scheduler`                             | `0.28.0`        | `MIT`                     | Local    |
| `source-map-js`                         | `1.3.0`         | `BSD-3-Clause`            | Local    |
| `split2`                                | `4.2.0`         | `ISC`                     | Local    |
| `sql.js`                                | `1.17.0`        | `MIT`                     | Local    |
| `std-env`                               | `4.3.0`         | `MIT`                     | Local    |
| `three`                                 | `0.187.0`       | `MIT`                     | Local    |
| `tinybench`                             | `6.2.5`         | `MIT`                     | Local    |
| `tinyexec`                              | `1.4.0`         | `MIT`                     | Local    |
| `tinyglobby`                            | `0.2.17`        | `MIT`                     | Local    |
| `topojson-client`                       | `3.1.0`         | `ISC`                     | Local    |
| `tslib`                                 | `2.9.1`         | `0BSD`                    | Local    |
| `typescript`                            | `7.0.2`         | `Apache-2.0`              | Local    |
| `undici-types`                          | `6.21.0`        | `MIT`                     | Local    |
| `universalify`                          | `0.1.2`         | `MIT`                     | Local    |
| `universalify`                          | `2.0.1`         | `MIT`                     | Local    |
| `unzipper`                              | `0.12.5`        | `MIT`                     | Local    |
| `urijs`                                 | `1.19.11`       | `MIT`                     | Local    |
| `utf8-byte-length`                      | `1.0.5`         | `(WTFPL OR MIT)`          | Local    |
| `util-deprecate`                        | `1.0.2`         | `MIT`                     | Local    |
| `vite`                                  | `8.4.1`         | `MIT`                     | Local    |
| `vitest`                                | `5.1.2`         | `MIT`                     | Local    |
| `webcrypto-core`                        | `1.9.2`         | `MIT`                     | Local    |
| `which`                                 | `2.0.2`         | `ISC`                     | Local    |
| `which`                                 | `5.0.0`         | `ISC`                     | Local    |
| `which`                                 | `6.0.1`         | `ISC`                     | Local    |
| `why-is-node-running`                   | `3.2.1`         | `MIT`                     | Local    |
| `wrap-ansi`                             | `7.0.0`         | `MIT`                     | Local    |
| `wrappy`                                | `1.0.2`         | `ISC`                     | Local    |
| `xmlbuilder`                            | `15.1.1`        | `MIT`                     | Local    |
| `xtend`                                 | `4.0.2`         | `MIT`                     | Local    |
| `y18n`                                  | `5.0.8`         | `ISC`                     | Local    |
| `yallist`                               | `4.0.0`         | `ISC`                     | Local    |
| `yallist`                               | `5.0.0`         | `BlueOak-1.0.0`           | Local    |
| `yargs`                                 | `17.7.3`        | `MIT`                     | Local    |
| `yargs-parser`                          | `21.1.1`        | `ISC`                     | Local    |
| `yocto-queue`                           | `0.1.0`         | `MIT`                     | Local    |

## External images and tools

- 3DCityDB `3dcitydb/3dcitydb-pg:17-3.4-5.2.0`, `3dcitydb/citydb-tool:1.4.1`,
  `node:22-alpine` and `nginx:stable-alpine` are separate distributions, not npm packages
  covered by the table. [3DCityDB](https://github.com/3dcitydb/3dcitydb/blob/v5.2.0/README.md)
  and [citydb-tool](https://github.com/3dcitydb/citydb-tool) declare Apache-2.0 for their
  own projects. Base images additionally contain operating-system libraries and other
  components with their own terms. Obtain the component-level inventory and notices for the
  exact image digests used by each release; the moving Node and nginx tags are not a fixed
  inventory. Docker images are separate from EPSq's source licence.
- Blender is an external application. EPSq's add-on is separately GPL-3.0-or-later; its
  source directory contains the licence text. Blender is not included in EPSq's images.

## Image component inventory

The following is a point-in-time scan on 2026-12-08 of locally available images with
`docker sbom --format syft-json`. Names, versions and licence strings are scanner output,
not a legal conclusion or a complete review of embedded files. `Unknown` means the scanner
found no licence metadata; it does not mean unlicensed. Versioned image tags and moving base
tags must be re-scanned for the actual release digest. The EPSq images below are local audit
builds; changes to this document alter their image IDs. Web bundles are separately covered
by Vite's generated notices and may not be identified by the image scanner.

### 3DCityDB database

Image: `3dcitydb/3dcitydb-pg:17-3.4-5.2.0` (published for linux/amd64 only); image ID: `sha256:9750c0da4bd088e69445e82f3e4d0e5d00fe83433b3eb7409e41491c7a853c27`. Scanner found 232 entries, 21 with no licence metadata. Scanned on 2026-12-11; the entries, versions and licence metadata are those the 2026-12-08 scan found in `17-3.4-5.1.4`.

| Component                         | Version                          | Type      | Licence metadata                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------- | -------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `adduser`                         | `3.118+deb11u1`                  | deb       | GPL-2                                                                                                                                                                                                                                                                                                                                                        |
| `apt`                             | `2.2.4`                          | deb       | GPL-2, GPLv2+                                                                                                                                                                                                                                                                                                                                                |
| `base-files`                      | `11.1+deb11u11`                  | deb       | GPL                                                                                                                                                                                                                                                                                                                                                          |
| `base-passwd`                     | `3.5.51`                         | deb       | GPL-2, public-domain                                                                                                                                                                                                                                                                                                                                         |
| `bash`                            | `5.1-2+deb11u1`                  | deb       | GPL-3                                                                                                                                                                                                                                                                                                                                                        |
| `bsdutils`                        | `1:2.36.1-8+deb11u2`             | deb       | BSD-2-clause, BSD-3-clause, BSD-4-clause, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                                                      |
| `ca-certificates`                 | `20210119`                       | deb       | GPL-2, GPL-2+, MPL-2.0                                                                                                                                                                                                                                                                                                                                       |
| `coreutils`                       | `8.32-4+b1`                      | deb       | GPL-3                                                                                                                                                                                                                                                                                                                                                        |
| `dash`                            | `0.5.11+git20200708+dd9ef66-5`   | deb       | BSD-3-Clause, BSD-3-clause, Expat, FSFUL, FSFULLR, GPL-2, GPL-2+, public-domain                                                                                                                                                                                                                                                                              |
| `debconf`                         | `1.5.77`                         | deb       | BSD-2-clause                                                                                                                                                                                                                                                                                                                                                 |
| `debian-archive-keyring`          | `2021.1.1+deb11u1`               | deb       | GPL                                                                                                                                                                                                                                                                                                                                                          |
| `debianutils`                     | `4.11.2`                         | deb       | GPL-2                                                                                                                                                                                                                                                                                                                                                        |
| `diffutils`                       | `1:3.7-5`                        | deb       | GFDL, GPL                                                                                                                                                                                                                                                                                                                                                    |
| `dirmngr`                         | `2.2.27-2+deb11u2`               | deb       | BSD-3-clause, CC0-1.0, Expat, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, RFC-Reference, TinySCHEME, permissive                                                                                                                                                                                                                                     |
| `dpkg`                            | `1.20.13`                        | deb       | BSD-2-clause, GPL-2, GPL-2+, public-domain-md5, public-domain-s-s-d                                                                                                                                                                                                                                                                                          |
| `e2fsprogs`                       | `1.46.2-2`                       | deb       | GPL-2, LGPL-2                                                                                                                                                                                                                                                                                                                                                |
| `findutils`                       | `4.8.0-1`                        | deb       | GFDL-1.3, GPL-3                                                                                                                                                                                                                                                                                                                                              |
| `fontconfig-config`               | `2.13.1-4.2`                     | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `fonts-dejavu-core`               | `2.37-2`                         | deb       | GPL-2, GPL-2+, bitstream-vera                                                                                                                                                                                                                                                                                                                                |
| `gcc-10-base`                     | `10.2.1-6`                       | deb       | Artistic, GFDL-1.2, GPL, GPL-2, GPL-3, LGPL                                                                                                                                                                                                                                                                                                                  |
| `gcc-9-base`                      | `9.3.0-22`                       | deb       | Artistic, GFDL-1.2, GPL, GPL-2, GPL-3, LGPL, LGPL-2.1+                                                                                                                                                                                                                                                                                                       |
| `gdal-data`                       | `3.2.2+dfsg-2+deb11u2`           | deb       | Apache-2.0, Artistic, BSD-3-Clause, Base64, Expat, GPL-1, GPL-1.0+, GPL-3, GPL-3+, HPND-3i, HPND-disclaimer, HPND-eos, HPND-p-sl-sgi, HPND-sl-gl-sgi, HPND-sl-sgi, IJG, ISC, ITT, Info-ZIP, JasPer-2.0, LGPL-2, LGPL-2+, PostgreSQL, Qhull, cpl-mem-cache, libpng, public-domain, zlib                                                                       |
| `github.com/moby/sys/user`        | `v0.1.0`                         | go-module | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `github.com/tianon/gosu`          | ``                               | go-module | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `gnupg`                           | `2.2.27-2+deb11u2`               | deb       | BSD-3-clause, CC0-1.0, Expat, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, RFC-Reference, TinySCHEME, permissive                                                                                                                                                                                                                                     |
| `gnupg-l10n`                      | `2.2.27-2+deb11u2`               | deb       | BSD-3-clause, CC0-1.0, Expat, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, RFC-Reference, TinySCHEME, permissive                                                                                                                                                                                                                                     |
| `gnupg-utils`                     | `2.2.27-2+deb11u2`               | deb       | BSD-3-clause, CC0-1.0, Expat, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, RFC-Reference, TinySCHEME, permissive                                                                                                                                                                                                                                     |
| `golang.org/x/sys`                | `v0.13.0`                        | go-module | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `gpg`                             | `2.2.27-2+deb11u2`               | deb       | BSD-3-clause, CC0-1.0, Expat, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, RFC-Reference, TinySCHEME, permissive                                                                                                                                                                                                                                     |
| `gpg-agent`                       | `2.2.27-2+deb11u2`               | deb       | BSD-3-clause, CC0-1.0, Expat, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, RFC-Reference, TinySCHEME, permissive                                                                                                                                                                                                                                     |
| `gpg-wks-client`                  | `2.2.27-2+deb11u2`               | deb       | BSD-3-clause, CC0-1.0, Expat, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, RFC-Reference, TinySCHEME, permissive                                                                                                                                                                                                                                     |
| `gpg-wks-server`                  | `2.2.27-2+deb11u2`               | deb       | BSD-3-clause, CC0-1.0, Expat, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, RFC-Reference, TinySCHEME, permissive                                                                                                                                                                                                                                     |
| `gpgconf`                         | `2.2.27-2+deb11u2`               | deb       | BSD-3-clause, CC0-1.0, Expat, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, RFC-Reference, TinySCHEME, permissive                                                                                                                                                                                                                                     |
| `gpgsm`                           | `2.2.27-2+deb11u2`               | deb       | BSD-3-clause, CC0-1.0, Expat, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, RFC-Reference, TinySCHEME, permissive                                                                                                                                                                                                                                     |
| `gpgv`                            | `2.2.27-2+deb11u2`               | deb       | BSD-3-clause, CC0-1.0, Expat, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, RFC-Reference, TinySCHEME, permissive                                                                                                                                                                                                                                     |
| `grep`                            | `3.6-1+deb11u1`                  | deb       | GPL-3, GPL-3+                                                                                                                                                                                                                                                                                                                                                |
| `gzip`                            | `1.10-4+deb11u1`                 | deb       | FSF-manpages, GFDL-1.3+-no-invariant, GFDL-3, GPL-3, GPL-3+                                                                                                                                                                                                                                                                                                  |
| `hostname`                        | `3.23`                           | deb       | GPL-2                                                                                                                                                                                                                                                                                                                                                        |
| `init-system-helpers`             | `1.60`                           | deb       | BSD-3-clause, GPL-2, GPL-2+                                                                                                                                                                                                                                                                                                                                  |
| `less`                            | `551-2+deb11u2`                  | deb       | GPL-3                                                                                                                                                                                                                                                                                                                                                        |
| `libacl1`                         | `2.2.53-10`                      | deb       | GPL-2, GPL-2+, LGPL-2+, LGPL-2.1                                                                                                                                                                                                                                                                                                                             |
| `libaec0`                         | `1.0.4-1`                        | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libaom0`                         | `1.0.0.errata1-3+deb11u2`        | deb       | BSD-2-Clause, BSD-2-clause, BSD-3-clause, Expat, ISC, public-domain-md5                                                                                                                                                                                                                                                                                      |
| `libapt-pkg6.0`                   | `2.2.4`                          | deb       | GPL-2, GPLv2+                                                                                                                                                                                                                                                                                                                                                |
| `libarmadillo10`                  | `1:10.1.2+dfsg-6+b1`             | deb       | Apache, Apache-2.0, GPL-2                                                                                                                                                                                                                                                                                                                                    |
| `libarpack2`                      | `3.8.0-1`                        | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libassuan0`                      | `2.5.3-7.1`                      | deb       | GAP, GAP~FSF, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+                                                                                                                                                                                                                                                                             |
| `libattr1`                        | `1:2.4.48-6`                     | deb       | GPL-2, GPL-2+, LGPL-2+, LGPL-2.1                                                                                                                                                                                                                                                                                                                             |
| `libaudit-common`                 | `1:3.0-2`                        | deb       | GPL-1, GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                                                                       |
| `libaudit1`                       | `1:3.0-2`                        | deb       | GPL-1, GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                                                                       |
| `libblas3`                        | `3.9.0-3+deb11u1`                | deb       | BSD-3-clause, BSD-3-clause-intel                                                                                                                                                                                                                                                                                                                             |
| `libblkid1`                       | `2.36.1-8+deb11u2`               | deb       | BSD-2-clause, BSD-3-clause, BSD-4-clause, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                                                      |
| `libboost-serialization1.74.0`    | `1.74.0-9`                       | deb       | Apache-2.0, BSD2, BSD3_DEShaw, BSD3_Google, BSL-1.0, Caramel, CrystalClear, HP, Jam, Kempf, MIT, NIST, OldBoost1, OldBoost2, OldBoost3, Python, SGI, Spencer, Zlib                                                                                                                                                                                           |
| `libbrotli1`                      | `1.0.9-2+b2`                     | deb       | MIT                                                                                                                                                                                                                                                                                                                                                          |
| `libbsd0`                         | `0.11.3-1+deb11u1`               | deb       | BSD-2-clause, BSD-2-clause-NetBSD, BSD-2-clause-author, BSD-2-clause-verbatim, BSD-3-clause, BSD-3-clause-John-Birrell, BSD-3-clause-Regents, BSD-3-clause-author, BSD-4-clause-Christopher-G-Demetriou, BSD-4-clause-Niels-Provos, BSD-5-clause-Peter-Wemm, Beerware, Expat, ISC, ISC-Original, public-domain                                               |
| `libbz2-1.0`                      | `1.0.8-4`                        | deb       | BSD-variant, GPL-2                                                                                                                                                                                                                                                                                                                                           |
| `libc-bin`                        | `2.31-13+deb11u11`               | deb       | GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                                                                              |
| `libc-l10n`                       | `2.31-13+deb11u11`               | deb       | GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                                                                              |
| `libc6`                           | `2.31-13+deb11u11`               | deb       | GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                                                                              |
| `libcap-ng0`                      | `0.7.9-2.2+b1`                   | deb       | GPL-2, GPL-3, LGPL-2.1                                                                                                                                                                                                                                                                                                                                       |
| `libcfitsio9`                     | `3.490-3`                        | deb       | GPL-2, LGPL-2                                                                                                                                                                                                                                                                                                                                                |
| `libcharls2`                      | `2.2.0+dfsg-2`                   | deb       | BSD-3-clause                                                                                                                                                                                                                                                                                                                                                 |
| `libcom-err2`                     | `1.46.2-2`                       | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libcrypt1`                       | `1:4.4.18-4`                     | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libcurl3-gnutls`                 | `7.74.0-1.3+deb11u13`            | deb       | BSD-3-Clause, BSD-4-Clause, ISC, curl, other, public-domain                                                                                                                                                                                                                                                                                                  |
| `libdap27`                        | `3.20.7-6`                       | deb       | GPL-2, LGPL-2.1, URI, W3C                                                                                                                                                                                                                                                                                                                                    |
| `libdapclient6v5`                 | `3.20.7-6`                       | deb       | GPL-2, LGPL-2.1, URI, W3C                                                                                                                                                                                                                                                                                                                                    |
| `libdav1d4`                       | `0.7.1-3+deb11u1`                | deb       | BSD-2-clause, ISC, public-domain                                                                                                                                                                                                                                                                                                                             |
| `libdb5.3`                        | `5.3.28+dfsg1-0.8`               | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libde265-0`                      | `1.0.11-0+deb11u3`               | deb       | BSD-4-clause, GPL-3, GPL-3+, LGPL-3, LGPL-3+, other-1, public-domain-1                                                                                                                                                                                                                                                                                       |
| `libdebconfclient0`               | `0.260`                          | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libdeflate0`                     | `1.7-1`                          | deb       | Expat                                                                                                                                                                                                                                                                                                                                                        |
| `libedit2`                        | `3.1-20191231-2+b1`              | deb       | BSD-3-clause                                                                                                                                                                                                                                                                                                                                                 |
| `libepsilon1`                     | `0.9.2+dfsg-5`                   | deb       | BSD-3-Clause, GPL-3, GPL-3+, LGPL-3+                                                                                                                                                                                                                                                                                                                         |
| `libexpat1`                       | `2.2.10-2+deb11u6`               | deb       | MIT                                                                                                                                                                                                                                                                                                                                                          |
| `libext2fs2`                      | `1.46.2-2`                       | deb       | GPL-2, LGPL-2                                                                                                                                                                                                                                                                                                                                                |
| `libffi7`                         | `3.3-6`                          | deb       | GPL                                                                                                                                                                                                                                                                                                                                                          |
| `libfontconfig1`                  | `2.13.1-4.2`                     | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libfreetype6`                    | `2.10.4+dfsg-1+deb11u1`          | deb       | Apache-2.0, BSD-3-Clause, FSFAP, FSFUL, FSFULLR, FTL, GPL-2, GPL-2+, GPL-3, GPL-3+, MIT, OFL-1.1, OpenGroup-BSD-like, Permissive, Public-Domain, Zlib                                                                                                                                                                                                        |
| `libfreexl1`                      | `1.0.6-1`                        | deb       | GPL-2, GPL-2+, LGPL-2.1, LGPL-2.1+, MPL-1.1, fsf-unlimited, fsf-unlimited-configure, fsf-unlimited-disclaimer, fsf-unlimited-makefile, install-sh                                                                                                                                                                                                            |
| `libfyba0`                        | `4.1.1-7`                        | deb       | GPL-2, GPL-2.0+, MIT                                                                                                                                                                                                                                                                                                                                         |
| `libgcc-s1`                       | `10.2.1-6`                       | deb       | Artistic, GFDL-1.2, GPL, GPL-2, GPL-3, LGPL                                                                                                                                                                                                                                                                                                                  |
| `libgcrypt20`                     | `1.8.7-6`                        | deb       | GPL-2, LGPL                                                                                                                                                                                                                                                                                                                                                  |
| `libgdal28`                       | `3.2.2+dfsg-2+deb11u2`           | deb       | Apache-2.0, Artistic, BSD-3-Clause, Base64, Expat, GPL-1, GPL-1.0+, GPL-3, GPL-3+, HPND-3i, HPND-disclaimer, HPND-eos, HPND-p-sl-sgi, HPND-sl-gl-sgi, HPND-sl-sgi, IJG, ISC, ITT, Info-ZIP, JasPer-2.0, LGPL-2, LGPL-2+, PostgreSQL, Qhull, cpl-mem-cache, libpng, public-domain, zlib                                                                       |
| `libgdbm-compat4`                 | `1.19-2`                         | deb       | GFDL-NIV-1.3+, GPL-2, GPL-2+, GPL-3, GPL-3+                                                                                                                                                                                                                                                                                                                  |
| `libgdbm6`                        | `1.19-2`                         | deb       | GFDL-NIV-1.3+, GPL-2, GPL-2+, GPL-3, GPL-3+                                                                                                                                                                                                                                                                                                                  |
| `libgeos-3.9.0`                   | `3.9.0-1`                        | deb       | Expat, LGPL-2.1, LGPL-2.1+, zlib                                                                                                                                                                                                                                                                                                                             |
| `libgeos-c1v5`                    | `3.9.0-1`                        | deb       | Expat, LGPL-2.1, LGPL-2.1+, zlib                                                                                                                                                                                                                                                                                                                             |
| `libgeotiff5`                     | `1.6.0-1`                        | deb       | BSD-3-Clause, BSD-4-Clause, GPL-2, GPL-2+, HPND-sl-sgi, MIT, attribution                                                                                                                                                                                                                                                                                     |
| `libgfortran5`                    | `10.2.1-6`                       | deb       | Artistic, GFDL-1.2, GPL, GPL-2, GPL-3, LGPL                                                                                                                                                                                                                                                                                                                  |
| `libgif7`                         | `5.1.9-2`                        | deb       | ISC, MIT                                                                                                                                                                                                                                                                                                                                                     |
| `libgmp10`                        | `2:6.2.1+dfsg-1+deb11u1`         | deb       | GPL, GPL-2, GPL-3, LGPL-3                                                                                                                                                                                                                                                                                                                                    |
| `libgmpxx4ldbl`                   | `2:6.2.1+dfsg-1+deb11u1`         | deb       | GPL, GPL-2, GPL-3, LGPL-3                                                                                                                                                                                                                                                                                                                                    |
| `libgnutls30`                     | `3.7.1-5+deb11u6`                | deb       | Apache-2.0, BSD-3-Clause, CC0, Expat, GFDL-1.3, GPL, GPL-3, GPLv3+, LGPL, LGPL-3, LGPLv2.1+, LGPLv3+_or_GPLv2+, The                                                                                                                                                                                                                                          |
| `libgpg-error0`                   | `1.38-2`                         | deb       | BSD-3-clause, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, g10-permissive                                                                                                                                                                                                                                                                                             |
| `libgssapi-krb5-2`                | `1.18.3-6+deb11u5`               | deb       | GPL-2                                                                                                                                                                                                                                                                                                                                                        |
| `libhdf4-0-alt`                   | `4.2.15-3`                       | deb       | Apache-2.0, BSD-3-Clause, GPL-2, GPL-2+, HDF4, NetCDF                                                                                                                                                                                                                                                                                                        |
| `libhdf5-103-1`                   | `1.10.6+repack-4+deb11u1`        | deb       | BSD-3-clause, GPL-2, GPL-2+                                                                                                                                                                                                                                                                                                                                  |
| `libhdf5-hl-100`                  | `1.10.6+repack-4+deb11u1`        | deb       | BSD-3-clause, GPL-2, GPL-2+                                                                                                                                                                                                                                                                                                                                  |
| `libheif1`                        | `1.11.0-1`                       | deb       | BOOST-1.0, BSD-3-clause, BSD-4-clause, GPL-3, GPL-3+, LGPL-3, LGPL-3+, MIT                                                                                                                                                                                                                                                                                   |
| `libhogweed6`                     | `3.7.3-1`                        | deb       | Expat, GAP, GPL, GPL-2, GPL-2+, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-3+, public-domain                                                                                                                                                                                                                                                                        |
| `libicu67`                        | `67.1-7`                         | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libidn2-0`                       | `2.3.0-5`                        | deb       | GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-3, LGPL-3+, Unicode                                                                                                                                                                                                                                                                                                       |
| `libjbig0`                        | `2.1-3.1+b2`                     | deb       | GPL-2, GPL-2+                                                                                                                                                                                                                                                                                                                                                |
| `libjpeg62-turbo`                 | `1:2.0.6-4`                      | deb       | BSD-3, BSD-BY-LC-NE, Expat, NTP, zlib                                                                                                                                                                                                                                                                                                                        |
| `libjson-c5`                      | `0.15-2+deb11u1`                 | deb       | Expat                                                                                                                                                                                                                                                                                                                                                        |
| `libjson-perl`                    | `4.03000-1`                      | deb       | Artistic, GPL-1, GPL-1+                                                                                                                                                                                                                                                                                                                                      |
| `libk5crypto3`                    | `1.18.3-6+deb11u5`               | deb       | GPL-2                                                                                                                                                                                                                                                                                                                                                        |
| `libkeyutils1`                    | `1.6.1-2`                        | deb       | GPL-2, GPL-2+, LGPL-2, LGPL-2+                                                                                                                                                                                                                                                                                                                               |
| `libkmlbase1`                     | `1.3.0-9`                        | deb       | BSD-3-Clause, GPL-3, GPL-3+, zlib                                                                                                                                                                                                                                                                                                                            |
| `libkmldom1`                      | `1.3.0-9`                        | deb       | BSD-3-Clause, GPL-3, GPL-3+, zlib                                                                                                                                                                                                                                                                                                                            |
| `libkmlengine1`                   | `1.3.0-9`                        | deb       | BSD-3-Clause, GPL-3, GPL-3+, zlib                                                                                                                                                                                                                                                                                                                            |
| `libkrb5-3`                       | `1.18.3-6+deb11u5`               | deb       | GPL-2                                                                                                                                                                                                                                                                                                                                                        |
| `libkrb5support0`                 | `1.18.3-6+deb11u5`               | deb       | GPL-2                                                                                                                                                                                                                                                                                                                                                        |
| `libksba8`                        | `1.5.0-3+deb11u2`                | deb       | FSFUL, GPL-3, LGPL-2.1-or-later                                                                                                                                                                                                                                                                                                                              |
| `liblapack3`                      | `3.9.0-3+deb11u1`                | deb       | BSD-3-clause, BSD-3-clause-intel                                                                                                                                                                                                                                                                                                                             |
| `liblcms2-2`                      | `2.12~rc1-2`                     | deb       | GPL-2, GPL-2+, GPL-3, MIT                                                                                                                                                                                                                                                                                                                                    |
| `libldap-2.4-2`                   | `2.4.57+dfsg-3+deb11u1`          | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libllvm13`                       | `1:13.0.1-6~deb11u1`             | deb       | APACHE-2-LLVM-EXCEPTIONS, Apache-2.0, BSD-3-Clause, BSD-3-clause, MIT, Python, solar-public-domain                                                                                                                                                                                                                                                           |
| `libltdl7`                        | `2.4.6-15`                       | deb       | GFDL, GPL                                                                                                                                                                                                                                                                                                                                                    |
| `liblz4-1`                        | `1.9.3-2`                        | deb       | BSD-2-clause, GPL-2, GPL-2+                                                                                                                                                                                                                                                                                                                                  |
| `liblzma5`                        | `5.2.5-2.1~deb11u1`              | deb       | Autoconf, GPL-2, GPL-2+, GPL-3, LGPL-2, LGPL-2.1, LGPL-2.1+, PD, PD-debian, config-h, noderivs, permissive-fsf, permissive-nowarranty, probably-PD                                                                                                                                                                                                           |
| `libmariadb3`                     | `1:10.5.26-0+deb11u2`            | deb       | Artistic, BSD-2-Clause, BSD-2-clause, BSD-3-clause, GPL-2, GPL-2+, GPL-2+-with-bison-exception, GPL-3, GPL-3+, GPL-3+-with-bison-exception, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, MIT/X11, SWsoft, public-domain, unlimited-free-doc, zlib/libpng                                                                                                      |
| `libmd0`                          | `1.0.3-3`                        | deb       | BSD-2-clause, BSD-2-clause-NetBSD, BSD-3-clause, BSD-3-clause-Aaron-D-Gifford, Beerware, ISC, public-domain-md4, public-domain-md5, public-domain-sha1                                                                                                                                                                                                       |
| `libminizip1`                     | `1.1-8+deb11u1`                  | deb       | zlib                                                                                                                                                                                                                                                                                                                                                         |
| `libmount1`                       | `2.36.1-8+deb11u2`               | deb       | BSD-2-clause, BSD-3-clause, BSD-4-clause, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                                                      |
| `libmpfr6`                        | `4.1.0-3`                        | deb       | LGPL-3                                                                                                                                                                                                                                                                                                                                                       |
| `libncursesw6`                    | `6.2+20201114-2+deb11u2`         | deb       | BSD-3-clause, MIT/X11, X11                                                                                                                                                                                                                                                                                                                                   |
| `libnetcdf18`                     | `1:4.7.4-1`                      | deb       | BSD-3-Clause, CC-BY-4.0, Expat, GPL-3, GPL-3+, HDF5, NetCDF, Unicode-data, Zlib, d4crc32, public-domain                                                                                                                                                                                                                                                      |
| `libnettle8`                      | `3.7.3-1`                        | deb       | Expat, GAP, GPL, GPL-2, GPL-2+, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-3+, public-domain                                                                                                                                                                                                                                                                        |
| `libnghttp2-14`                   | `1.43.0-1+deb11u2`               | deb       | BSD-2-clause, Expat, GPL-3, GPL-3+, MIT, SIL-OFL-1.1, all-permissive                                                                                                                                                                                                                                                                                         |
| `libnpth0`                        | `1.6-3`                          | deb       | LGPL-2.1, LGPL-2.1+                                                                                                                                                                                                                                                                                                                                          |
| `libnsl2`                         | `1.3.0-2`                        | deb       | BSD-3-clause, GPL-2, GPL-2+-autoconf-exception, GPL-2+-libtool-exception, GPL-3, GPL-3+-autoconf-exception, LGPL-2.1, LGPL-2.1+, MIT, permissive-autoconf-m4, permissive-autoconf-m4-no-warranty, permissive-configure, permissive-fsf, permissive-makefile-in                                                                                               |
| `libnspr4`                        | `2:4.29-1`                       | deb       | MPL-2.0                                                                                                                                                                                                                                                                                                                                                      |
| `libnss-wrapper`                  | `1.1.11-1`                       | deb       | BSD-3-clauses                                                                                                                                                                                                                                                                                                                                                |
| `libnss3`                         | `2:3.61-1+deb11u3`               | deb       | BSD-3, MIT, MPL-2.0, Zlib, public-domain                                                                                                                                                                                                                                                                                                                     |
| `libnuma1`                        | `2.0.12-1+b1`                    | deb       | GPL, LGPL                                                                                                                                                                                                                                                                                                                                                    |
| `libodbc1`                        | `2.3.6-0.1+b1`                   | deb       | GPL-2, GPL-2+, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+                                                                                                                                                                                                                                                                                                          |
| `libogdi4.1`                      | `4.1.0+ds-5`                     | deb       | GPL-2, GPL-2+, LGPL-2.1, LGPL-2.1+, MIT, OGDI-3I, OGDI-LAS, OGDI-QUEEN, VPFLIB, public-domain                                                                                                                                                                                                                                                                |
| `libopenjp2-7`                    | `2.4.0-3`                        | deb       | BSD-2, BSD-3, LIBPNG, LIBTIFF, LIBTIFF-GLARSON, LIBTIFF-PIXAR, MIT, ZLIB, public-domain                                                                                                                                                                                                                                                                      |
| `libp11-kit0`                     | `0.23.22-1`                      | deb       | BSD-3-Clause, ISC, ISC+IBM, permissive-like-automake-output, same-as-rest-of-p11kit                                                                                                                                                                                                                                                                          |
| `libpam-modules`                  | `1.4.0-9+deb11u1`                | deb       | GPL                                                                                                                                                                                                                                                                                                                                                          |
| `libpam-modules-bin`              | `1.4.0-9+deb11u1`                | deb       | GPL                                                                                                                                                                                                                                                                                                                                                          |
| `libpam-runtime`                  | `1.4.0-9+deb11u1`                | deb       | GPL                                                                                                                                                                                                                                                                                                                                                          |
| `libpam0g`                        | `1.4.0-9+deb11u1`                | deb       | GPL                                                                                                                                                                                                                                                                                                                                                          |
| `libpcre2-8-0`                    | `10.36-2+deb11u1`                | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libpcre3`                        | `2:8.39-13`                      | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libperl5.32`                     | `5.32.1-4+deb11u3`               | deb       | Artistic, Artistic-2, Artistic-dist, BSD-3-clause, BSD-3-clause-GENERIC, BSD-3-clause-with-weird-numbering, BSD-4-clause-POWERDOG, BZIP, DONT-CHANGE-THE-GPL, Expat, GPL-1, GPL-1+, GPL-2, GPL-2+, GPL-3+-WITH-BISON-EXCEPTION, HSIEH-BSD, HSIEH-DERIVATIVE, LGPL-2.1, REGCOMP, REGCOMP,, RRA-KEEP-THIS-NOTICE, SDBM-PUBLIC-DOMAIN, TEXT-TABS, Unicode, ZLIB |
| `libpng16-16`                     | `1.6.37-3`                       | deb       | Apache-2.0, BSD-3-clause, BSD-like-with-advertising-clause, GPL-2, GPL-2+, expat, libpng                                                                                                                                                                                                                                                                     |
| `libpoppler102`                   | `20.09.0-3.1+deb11u1`            | deb       | Apache-2.0, GPL-2, GPL-3                                                                                                                                                                                                                                                                                                                                     |
| `libpq5`                          | `17.0-1.pgdg110+1`               | deb       | Artistic, BSD-2-clause, BSD-3-Clause, BSD-3-clause, Custom-Unicode, Custom-pg_dump, Custom-regex, GPL-1, PostgreSQL, Tcl, double-metaphone, nagaysau-ishii                                                                                                                                                                                                   |
| `libproj19`                       | `7.2.1-1`                        | deb       | Apache-2.0, BSD-3-Clause, Expat, GPL-2, GPL-2+, GPL-3, GPL-3+, LRUCache11, public-domain                                                                                                                                                                                                                                                                     |
| `libprotobuf-c1`                  | `1.3.3-1+b2`                     | deb       | BSD-2-Clause, BSD-3-Clause, permissive                                                                                                                                                                                                                                                                                                                       |
| `libpsl5`                         | `0.21.0-1.2`                     | deb       | Chromium, MIT                                                                                                                                                                                                                                                                                                                                                |
| `libqhull8.0`                     | `2020.2-3`                       | deb       | GPL-3, GPL-3+, Qhull                                                                                                                                                                                                                                                                                                                                         |
| `libquadmath0`                    | `10.2.1-6`                       | deb       | Artistic, GFDL-1.2, GPL, GPL-2, GPL-3, LGPL                                                                                                                                                                                                                                                                                                                  |
| `libreadline8`                    | `8.1-1`                          | deb       | GFDL, GPL-3                                                                                                                                                                                                                                                                                                                                                  |
| `librtmp1`                        | `2.4+20151223.gitfa8646d.1-2+b2` | deb       | GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                                                                              |
| `librttopo1`                      | `1.1.0-2`                        | deb       | GPL-2, GPL-2+                                                                                                                                                                                                                                                                                                                                                |
| `libsasl2-2`                      | `2.1.27+dfsg-2.1+deb11u1`        | deb       | BSD-4-clause, GPL-3, GPL-3+                                                                                                                                                                                                                                                                                                                                  |
| `libsasl2-modules-db`             | `2.1.27+dfsg-2.1+deb11u1`        | deb       | BSD-4-clause, GPL-3, GPL-3+                                                                                                                                                                                                                                                                                                                                  |
| `libseccomp2`                     | `2.5.1-1+deb11u1`                | deb       | LGPL-2.1                                                                                                                                                                                                                                                                                                                                                     |
| `libselinux1`                     | `3.1-3`                          | deb       | GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                                                                              |
| `libsemanage-common`              | `3.1-1`                          | deb       | GPL, LGPL                                                                                                                                                                                                                                                                                                                                                    |
| `libsemanage1`                    | `3.1-1+b2`                       | deb       | GPL, LGPL                                                                                                                                                                                                                                                                                                                                                    |
| `libsepol1`                       | `3.1-1`                          | deb       | GPL, LGPL                                                                                                                                                                                                                                                                                                                                                    |
| `libsfcgal1`                      | `1.3.9-2`                        | deb       | BSL-1.0, CGAL-Commercial, GPL-3, GPL-3+, LGPL-2, LGPL-2+, LGPL-3, LGPL-3+                                                                                                                                                                                                                                                                                    |
| `libsmartcols1`                   | `2.36.1-8+deb11u2`               | deb       | BSD-2-clause, BSD-3-clause, BSD-4-clause, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                                                      |
| `libspatialite7`                  | `5.0.1-2`                        | deb       | BSD-4-Clause, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, MPL-1.1, public-domain                                                                                                                                                                                                                                                     |
| `libsqlite3-0`                    | `3.34.1-3`                       | deb       | GPL-2, GPL-2+, public-domain                                                                                                                                                                                                                                                                                                                                 |
| `libss2`                          | `1.46.2-2`                       | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libssh2-1`                       | `1.9.0-2+deb11u1`                | deb       | BSD3                                                                                                                                                                                                                                                                                                                                                         |
| `libssl1.1`                       | `1.1.1w-0+deb11u1`               | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libstdc++6`                      | `10.2.1-6`                       | deb       | Artistic, GFDL-1.2, GPL, GPL-2, GPL-3, LGPL                                                                                                                                                                                                                                                                                                                  |
| `libsuperlu5`                     | `5.2.2+dfsg1-2`                  | deb       | BSD-3-clause, GPL-2, GPL-2+, permissive, permissive-colamd                                                                                                                                                                                                                                                                                                   |
| `libsystemd0`                     | `247.3-7+deb11u6`                | deb       | CC0-1.0, Expat, GPL-2, GPL-2+, LGPL-2.1, LGPL-2.1+, public-domain                                                                                                                                                                                                                                                                                            |
| `libsz2`                          | `1.0.4-1`                        | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libtasn1-6`                      | `4.16.0-2+deb11u1`               | deb       | GFDL-1.3, GPL-3, LGPL, LGPL-2.1                                                                                                                                                                                                                                                                                                                              |
| `libtiff5`                        | `4.2.0-1+deb11u5`                | deb       | Hylafax                                                                                                                                                                                                                                                                                                                                                      |
| `libtinfo6`                       | `6.2+20201114-2+deb11u2`         | deb       | BSD-3-clause, MIT/X11, X11                                                                                                                                                                                                                                                                                                                                   |
| `libtirpc-common`                 | `1.3.1-1+deb11u1`                | deb       | BSD-3-Clause, GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                                                                |
| `libtirpc3`                       | `1.3.1-1+deb11u1`                | deb       | BSD-3-Clause, GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                                                                |
| `libudev1`                        | `247.3-7+deb11u6`                | deb       | CC0-1.0, Expat, GPL-2, GPL-2+, LGPL-2.1, LGPL-2.1+, public-domain                                                                                                                                                                                                                                                                                            |
| `libunistring2`                   | `0.9.10-4`                       | deb       | FreeSoftware, GFDL-1.2, GFDL-1.2+, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-3, LGPL-3+, MIT                                                                                                                                                                                                                                                                        |
| `liburiparser1`                   | `0.9.4+dfsg-1+deb11u1`           | deb       | BSD-3-clause, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+                                                                                                                                                                                                                                                                                                             |
| `libuuid1`                        | `2.36.1-8+deb11u2`               | deb       | BSD-2-clause, BSD-3-clause, BSD-4-clause, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                                                      |
| `libwebp6`                        | `0.6.1-2.1+deb11u2`              | deb       | Apache-2.0                                                                                                                                                                                                                                                                                                                                                   |
| `libx265-192`                     | `3.4-2`                          | deb       | Expat, GPL-2, GPL-2+, ISC, LGPL-2.1, LGPL-2.1+                                                                                                                                                                                                                                                                                                               |
| `libxerces-c3.2`                  | `3.2.3+debian-3+deb11u1`         | deb       | Apache-2.0, GPL-2, GPL-2+, GPL-3, GPL-3+, X11-install-sh, permissive-configure, permissive-fsf, xerces-Apache-2.0                                                                                                                                                                                                                                            |
| `libxml2`                         | `2.9.10+dfsg-6.7+deb11u5`        | deb       | ISC, MIT-1                                                                                                                                                                                                                                                                                                                                                   |
| `libxslt1.1`                      | `1.1.34-4+deb11u1`               | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `libxxhash0`                      | `0.8.0-2`                        | deb       | BSD-2-clause, GPL-2                                                                                                                                                                                                                                                                                                                                          |
| `libz3-4`                         | `4.8.10-1`                       | deb       | Expat, GPL-2, GPL-2+                                                                                                                                                                                                                                                                                                                                         |
| `libzstd1`                        | `1.4.8+dfsg-2.1`                 | deb       | BSD-3-clause, Expat, GPL-2, zlib                                                                                                                                                                                                                                                                                                                             |
| `locales`                         | `2.31-13+deb11u11`               | deb       | GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                                                                              |
| `login`                           | `1:4.8.1-1`                      | deb       | GPL-2                                                                                                                                                                                                                                                                                                                                                        |
| `logsave`                         | `1.46.2-2`                       | deb       | GPL-2, LGPL-2                                                                                                                                                                                                                                                                                                                                                |
| `lsb-base`                        | `11.1.0`                         | deb       | BSD-3-clause, GPL-2                                                                                                                                                                                                                                                                                                                                          |
| `mariadb-common`                  | `1:10.5.26-0+deb11u2`            | deb       | Artistic, BSD-2-Clause, BSD-2-clause, BSD-3-clause, GPL-2, GPL-2+, GPL-2+-with-bison-exception, GPL-3, GPL-3+, GPL-3+-with-bison-exception, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, MIT/X11, SWsoft, public-domain, unlimited-free-doc, zlib/libpng                                                                                                      |
| `mawk`                            | `1.3.4.20200120-2`               | deb       | GPL-2                                                                                                                                                                                                                                                                                                                                                        |
| `mount`                           | `2.36.1-8+deb11u2`               | deb       | BSD-2-clause, BSD-3-clause, BSD-4-clause, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                                                      |
| `mysql-common`                    | `5.8+1.0.7`                      | deb       | GPL-2, GPL-2+                                                                                                                                                                                                                                                                                                                                                |
| `ncurses-base`                    | `6.2+20201114-2+deb11u2`         | deb       | BSD-3-clause, MIT/X11, X11                                                                                                                                                                                                                                                                                                                                   |
| `ncurses-bin`                     | `6.2+20201114-2+deb11u2`         | deb       | BSD-3-clause, MIT/X11, X11                                                                                                                                                                                                                                                                                                                                   |
| `netbase`                         | `6.3`                            | deb       | GPL-2                                                                                                                                                                                                                                                                                                                                                        |
| `odbcinst`                        | `2.3.6-0.1+b1`                   | deb       | GPL-2, GPL-2+, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+                                                                                                                                                                                                                                                                                                          |
| `odbcinst1debian2`                | `2.3.6-0.1+b1`                   | deb       | GPL-2, GPL-2+, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+                                                                                                                                                                                                                                                                                                          |
| `openssl`                         | `1.1.1w-0+deb11u1`               | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `passwd`                          | `1:4.8.1-1`                      | deb       | GPL-2                                                                                                                                                                                                                                                                                                                                                        |
| `perl`                            | `5.32.1-4+deb11u3`               | deb       | Artistic, Artistic-2, Artistic-dist, BSD-3-clause, BSD-3-clause-GENERIC, BSD-3-clause-with-weird-numbering, BSD-4-clause-POWERDOG, BZIP, DONT-CHANGE-THE-GPL, Expat, GPL-1, GPL-1+, GPL-2, GPL-2+, GPL-3+-WITH-BISON-EXCEPTION, HSIEH-BSD, HSIEH-DERIVATIVE, LGPL-2.1, REGCOMP, REGCOMP,, RRA-KEEP-THIS-NOTICE, SDBM-PUBLIC-DOMAIN, TEXT-TABS, Unicode, ZLIB |
| `perl-base`                       | `5.32.1-4+deb11u3`               | deb       | Artistic, Artistic-2, Artistic-dist, BSD-3-clause, BSD-3-clause-GENERIC, BSD-3-clause-with-weird-numbering, BSD-4-clause-POWERDOG, BZIP, DONT-CHANGE-THE-GPL, Expat, GPL-1, GPL-1+, GPL-2, GPL-2+, GPL-3+-WITH-BISON-EXCEPTION, HSIEH-BSD, HSIEH-DERIVATIVE, LGPL-2.1, REGCOMP, REGCOMP,, RRA-KEEP-THIS-NOTICE, SDBM-PUBLIC-DOMAIN, TEXT-TABS, Unicode, ZLIB |
| `perl-modules-5.32`               | `5.32.1-4+deb11u3`               | deb       | Artistic, Artistic-2, Artistic-dist, BSD-3-clause, BSD-3-clause-GENERIC, BSD-3-clause-with-weird-numbering, BSD-4-clause-POWERDOG, BZIP, DONT-CHANGE-THE-GPL, Expat, GPL-1, GPL-1+, GPL-2, GPL-2+, GPL-3+-WITH-BISON-EXCEPTION, HSIEH-BSD, HSIEH-DERIVATIVE, LGPL-2.1, REGCOMP, REGCOMP,, RRA-KEEP-THIS-NOTICE, SDBM-PUBLIC-DOMAIN, TEXT-TABS, Unicode, ZLIB |
| `pinentry-curses`                 | `1.1.0-4`                        | deb       | GPL-2, GPL-2+, LGPL-3, LGPL-3+, X11                                                                                                                                                                                                                                                                                                                          |
| `postgresql-17`                   | `17.0-1.pgdg110+1`               | deb       | Artistic, BSD-2-clause, BSD-3-Clause, BSD-3-clause, Custom-Unicode, Custom-pg_dump, Custom-regex, GPL-1, PostgreSQL, Tcl, double-metaphone, nagaysau-ishii                                                                                                                                                                                                   |
| `postgresql-17-postgis-3`         | `3.4.3+dfsg-2.pgdg110+1`         | deb       | Apache-2.0, BSD-3-Clause, BSL-1.0, CC-BY-SA-3.0, CCPL, Expat, GPL-2, GPL-2+, GPL-3, GPL-3+, ISC, LGPL-2, LGPL-2+, PostgreSQL, public-domain, uthash                                                                                                                                                                                                          |
| `postgresql-17-postgis-3-scripts` | `3.4.3+dfsg-2.pgdg110+1`         | deb       | Apache-2.0, BSD-3-Clause, BSL-1.0, CC-BY-SA-3.0, CCPL, Expat, GPL-2, GPL-2+, GPL-3, GPL-3+, ISC, LGPL-2, LGPL-2+, PostgreSQL, public-domain, uthash                                                                                                                                                                                                          |
| `postgresql-client-17`            | `17.0-1.pgdg110+1`               | deb       | Artistic, BSD-2-clause, BSD-3-Clause, BSD-3-clause, Custom-Unicode, Custom-pg_dump, Custom-regex, GPL-1, PostgreSQL, Tcl, double-metaphone, nagaysau-ishii                                                                                                                                                                                                   |
| `postgresql-client-common`        | `264.pgdg110+1`                  | deb       | GPL-2, GPL-2+                                                                                                                                                                                                                                                                                                                                                |
| `postgresql-common`               | `264.pgdg110+1`                  | deb       | GPL-2, GPL-2+                                                                                                                                                                                                                                                                                                                                                |
| `proj-data`                       | `7.2.1-1`                        | deb       | Apache-2.0, BSD-3-Clause, Expat, GPL-2, GPL-2+, GPL-3, GPL-3+, LRUCache11, public-domain                                                                                                                                                                                                                                                                     |
| `readline-common`                 | `8.1-1`                          | deb       | GFDL, GPL-3                                                                                                                                                                                                                                                                                                                                                  |
| `sed`                             | `4.7-1`                          | deb       | GPL-3                                                                                                                                                                                                                                                                                                                                                        |
| `sensible-utils`                  | `0.0.14`                         | deb       | All-permissive, GPL-2, GPL-2+, configure, installsh                                                                                                                                                                                                                                                                                                          |
| `ssl-cert`                        | `1.1.0+nmu1`                     | deb       | BSD-3-clause                                                                                                                                                                                                                                                                                                                                                 |
| `sysvinit-utils`                  | `2.96-7+deb11u1`                 | deb       | GPL-2, GPL-2+                                                                                                                                                                                                                                                                                                                                                |
| `tar`                             | `1.34+dfsg-1+deb11u1`            | deb       | GPL-2, GPL-3                                                                                                                                                                                                                                                                                                                                                 |
| `tzdata`                          | `2024a-0+deb11u1`                | deb       | Unknown                                                                                                                                                                                                                                                                                                                                                      |
| `ucf`                             | `3.0043`                         | deb       | GPL-2                                                                                                                                                                                                                                                                                                                                                        |
| `util-linux`                      | `2.36.1-8+deb11u2`               | deb       | BSD-2-clause, BSD-3-clause, BSD-4-clause, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                                                      |
| `xz-utils`                        | `5.2.5-2.1~deb11u1`              | deb       | Autoconf, GPL-2, GPL-2+, GPL-3, LGPL-2, LGPL-2.1, LGPL-2.1+, PD, PD-debian, config-h, noderivs, permissive-fsf, permissive-nowarranty, probably-PD                                                                                                                                                                                                           |
| `zlib1g`                          | `1:1.2.11.dfsg-2+deb11u2`        | deb       | Zlib                                                                                                                                                                                                                                                                                                                                                         |
| `zstd`                            | `1.4.8+dfsg-2.1`                 | deb       | BSD-3-clause, Expat, GPL-2, zlib                                                                                                                                                                                                                                                                                                                             |

### citydb-tool

Image: `3dcitydb/citydb-tool:1.4.1`; image ID: `sha256:828bf3e326bbafcc93ac8607df27b332a78a3417678e15cbab0e79db2e03f8da`. Scanner found 193 entries, 89 with no licence metadata.

| Component                          | Version                        | Type         | Licence metadata                                                                                                                                                                                                                                                                                                 |
| ---------------------------------- | ------------------------------ | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adduser`                          | `3.137ubuntu1`                 | deb          | GPL-2, GPL-2+                                                                                                                                                                                                                                                                                                    |
| `apiguardian-api`                  | `1.1.2`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `apt`                              | `2.8.3`                        | deb          | BSD-3-clause, Expat, GPL-2, GPL-2+                                                                                                                                                                                                                                                                               |
| `base-files`                       | `13ubuntu10.5`                 | deb          | GPL                                                                                                                                                                                                                                                                                                              |
| `base-passwd`                      | `3.6.3build1`                  | deb          | GPL-2, public-domain                                                                                                                                                                                                                                                                                             |
| `bash`                             | `5.2.21-2ubuntu4`              | deb          | BSD-4-clause-UC, GFDL-1.3, GFDL-NIV-1.3, GPL-2, GPL-2+, GPL-3, GPL-3+, Latex2e, MIT-like, permissive                                                                                                                                                                                                             |
| `bsdutils`                         | `1:2.39.3-9ubuntu6.6`          | deb          | BSD-3-clause, BSD-4-clause, BSLA, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                  |
| `ca-certificates`                  | `20260601~24.04.1`             | deb          | GPL-2, GPL-2+, MPL-2.0                                                                                                                                                                                                                                                                                           |
| `checker-qual`                     | `3.55.1`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citydb-cli`                       | `1.4.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citydb-config`                    | `1.4.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citydb-core`                      | `1.4.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citydb-database`                  | `1.4.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citydb-database-postgres`         | `1.4.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citydb-io`                        | `1.4.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citydb-io-citygml`                | `1.4.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citydb-model`                     | `1.4.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citydb-operation`                 | `1.4.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citydb-plugin`                    | `1.4.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citydb-query`                     | `1.4.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citydb-util`                      | `1.4.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citygml4j-cityjson`               | `3.5.2`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citygml4j-core`                   | `3.5.2`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `citygml4j-xml`                    | `3.5.2`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `classindex`                       | `3.13.1`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `commonmark`                       | `0.30.0`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `commonmark-ext-gfm-strikethrough` | `0.30.0`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `commonmark-ext-gfm-tables`        | `0.30.0`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `commons-codec`                    | `1.19.0`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `commons-compress`                 | `1.28.0`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `commons-csv`                      | `1.14.1`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `commons-io`                       | `2.22.0`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `commons-lang3`                    | `3.18.0`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `commons-pool`                     | `1.5.4`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `coreutils`                        | `9.4-3ubuntu6.3`               | deb          | BSD-4-clause-UC, FSFULLR, GFDL-1.3, GFDL-NIV-1.3, GPL-3, GPL-3+, ISC                                                                                                                                                                                                                                             |
| `dash`                             | `0.5.12-6ubuntu5`              | deb          | BSD-3-Clause, BSD-3-clause, GPL-2, GPL-2+, public-domain                                                                                                                                                                                                                                                         |
| `debconf`                          | `1.5.86ubuntu1`                | deb          | BSD-2-clause                                                                                                                                                                                                                                                                                                     |
| `debianutils`                      | `5.17build1`                   | deb          | GPL-2, GPL-2+, SMAIL-GPL, public-domain                                                                                                                                                                                                                                                                          |
| `diffutils`                        | `1:3.10-1ubuntu0.1`            | deb          | FSFAP, FSFULLR, GFDL-1.3, GFDL-NIV-1.3, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-2, LGPL-2.0+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3.0+, X11, public-domain                                                                                                                                                              |
| `dpkg`                             | `1.22.6ubuntu6.6`              | deb          | GPL-2, GPL-2+, public-domain-s-s-d                                                                                                                                                                                                                                                                               |
| `e2fsprogs`                        | `1.47.0-2.4~exp1ubuntu4.1`     | deb          | Apache-2, Apache-2.0, BSD-3-Clause, GPL, GPL-2, GPL-2+, ISC, Kazlib, LGPL-2, Latex2e                                                                                                                                                                                                                             |
| `ejml-core`                        | `0.41-module`                  | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `ejml-ddense`                      | `0.41-module`                  | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `fastjson2`                        | `2.0.66`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `findutils`                        | `4.9.0-5build1`                | deb          | BSD-3-clause, FSFAP, FSFULLR, GFDL-1.3, GFDL-NIV-1.3+, GPL, GPL-2, GPL-2+, GPL-3, GPL-3+, ISC, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, X11, public-domain                                                                                                                                         |
| `fontconfig`                       | `2.15.0-1.1ubuntu2`            | deb          | Unknown                                                                                                                                                                                                                                                                                                          |
| `fontconfig-config`                | `2.15.0-1.1ubuntu2`            | deb          | Unknown                                                                                                                                                                                                                                                                                                          |
| `fonts-dejavu-core`                | `2.37-8`                       | deb          | GPL-2, GPL-2+, bitstream-vera                                                                                                                                                                                                                                                                                    |
| `fonts-dejavu-mono`                | `2.37-8`                       | deb          | GPL-2, GPL-2+, bitstream-vera                                                                                                                                                                                                                                                                                    |
| `gcc-14-base`                      | `14.2.0-4ubuntu2~24.04.1`      | deb          | Artistic, GFDL-1.2, GPL, GPL-3, LGPL                                                                                                                                                                                                                                                                             |
| `GeographicLib-Java`               | `1.49`                         | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `gml-objects`                      | `2.1.0`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `gpgv`                             | `2.4.4-2ubuntu17.6`            | deb          | BSD-3-clause, CC0-1.0, Expat, GPL-2+, GPL-2.0, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, RFC-Reference, TinySCHEME, permissive                                                                                                                                                                        |
| `grep`                             | `3.11-4build1`                 | deb          | GPL-3, GPL-3+                                                                                                                                                                                                                                                                                                    |
| `gt-api`                           | `35.2`                         | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `gt-epsg-extension`                | `35.2`                         | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `gt-epsg-wkt`                      | `35.2`                         | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `gt-metadata`                      | `35.2`                         | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `gt-referencing`                   | `35.2`                         | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `gzip`                             | `1.12-1ubuntu3.2`              | deb          | FSF-manpages, GFDL-1.3+-no-invariant, GFDL-3, GPL-3, GPL-3+                                                                                                                                                                                                                                                      |
| `h2-mvstore`                       | `2.5.252`                      | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `hostname`                         | `3.23+nmu2ubuntu2`             | deb          | GPL-2                                                                                                                                                                                                                                                                                                            |
| `imagen-core`                      | `0.9.3`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `indriya`                          | `2.2`                          | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `init-system-helpers`              | `1.66ubuntu1`                  | deb          | BSD-3-clause, GPL-2, GPL-2+                                                                                                                                                                                                                                                                                      |
| `isorelax`                         | `20090621`                     | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `jackson-annotations`              | `2.22`                         | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `jackson-core`                     | `2.22.3`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `jackson-core`                     | `3.2.4`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `jackson-databind`                 | `2.22.3`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `jackson-databind`                 | `3.2.4`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `jakarta.annotation-api`           | `1.3.4`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `jakarta.inject-api`               | `2.0.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `jgridshift-core`                  | `1.3`                          | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `jrt-fs`                           | `25.0.4.1`                     | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `jts-core`                         | `1.20.0`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `libacl1`                          | `2.3.2-1build1.1`              | deb          | GPL-2, GPL-2+, LGPL-2+, LGPL-2.1                                                                                                                                                                                                                                                                                 |
| `libapt-pkg6.0t64`                 | `2.8.3`                        | deb          | BSD-3-clause, Expat, GPL-2, GPL-2+                                                                                                                                                                                                                                                                               |
| `libassuan0`                       | `2.5.6-1build1`                | deb          | GAP, GAP~FSF, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+                                                                                                                                                                                                                                 |
| `libattr1`                         | `1:2.5.2-1ubuntu0.1`           | deb          | GPL-2, GPL-2+, LGPL-2+, LGPL-2.1                                                                                                                                                                                                                                                                                 |
| `libaudit-common`                  | `1:3.1.2-2.1ubuntu0.1`         | deb          | GPL-1, GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                           |
| `libaudit1`                        | `1:3.1.2-2.1ubuntu0.1`         | deb          | GPL-1, GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                           |
| `libblkid1`                        | `2.39.3-9ubuntu6.6`            | deb          | BSD-3-clause, BSD-4-clause, BSLA, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                  |
| `libbrotli1`                       | `1.1.0-2build2`                | deb          | MIT                                                                                                                                                                                                                                                                                                              |
| `libbz2-1.0`                       | `1.0.8-5.1ubuntu0.1`           | deb          | BSD-variant, GPL-2                                                                                                                                                                                                                                                                                               |
| `libc-bin`                         | `2.39-0ubuntu8.9`              | deb          | GFDL-1.3, GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                        |
| `libc6`                            | `2.39-0ubuntu8.9`              | deb          | GFDL-1.3, GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                        |
| `libcap-ng0`                       | `0.8.4-2build2`                | deb          | GPL-2, GPL-2+, GPL-3, LGPL-2.1, LGPL-2.1+                                                                                                                                                                                                                                                                        |
| `libcap2`                          | `1:2.66-5ubuntu2.4`            | deb          | BSD-3-clause, GPL-2, GPL-2+                                                                                                                                                                                                                                                                                      |
| `libcom-err2`                      | `1.47.0-2.4~exp1ubuntu4.1`     | deb          | Apache-2, Apache-2.0, BSD-3-Clause, GPL, GPL-2, GPL-2+, ISC, Kazlib, LGPL-2, Latex2e                                                                                                                                                                                                                             |
| `libcrypt1`                        | `1:4.4.36-4build1`             | deb          | Unknown                                                                                                                                                                                                                                                                                                          |
| `libdb5.3t64`                      | `5.3.28+dfsg2-7`               | deb          | Artistic, BSD-3-clause, BSD-3-clause-fjord, GPL, GPL-3, MIT-old, Ms-PL, Sleepycat, TCL-like, X11, zlib                                                                                                                                                                                                           |
| `libdebconfclient0`                | `0.271ubuntu3`                 | deb          | BSD-2-Clause, BSD-2-clause, GPL-2, GPL-2+                                                                                                                                                                                                                                                                        |
| `libexpat1`                        | `2.6.1-2ubuntu0.6`             | deb          | MIT                                                                                                                                                                                                                                                                                                              |
| `libext2fs2t64`                    | `1.47.0-2.4~exp1ubuntu4.1`     | deb          | Apache-2, Apache-2.0, BSD-3-Clause, GPL, GPL-2, GPL-2+, ISC, Kazlib, LGPL-2, Latex2e                                                                                                                                                                                                                             |
| `libffi8`                          | `3.4.6-1build1`                | deb          | Expat, GPL, GPL-2+, GPL-3+, MPL-1.1, X11, public-domain                                                                                                                                                                                                                                                          |
| `libfontconfig1`                   | `2.15.0-1.1ubuntu2`            | deb          | Unknown                                                                                                                                                                                                                                                                                                          |
| `libfreetype6`                     | `2.13.2+dfsg-1ubuntu0.2`       | deb          | BSD-3-Clause, BSL-1.0, Expat, FSFAP, FTL, GPL-2, GPL-2+, GPL-3, GPL-3+, MIT-Modern-Variant, MIT-SMC, OpenGroup-MIT, Public-Domain, Zlib                                                                                                                                                                          |
| `libgcc-s1`                        | `14.2.0-4ubuntu2~24.04.1`      | deb          | Artistic, GFDL-1.2, GPL, GPL-3, LGPL                                                                                                                                                                                                                                                                             |
| `libgcrypt20`                      | `1.10.3-2ubuntu0.2`            | deb          | GPL-2, LGPL                                                                                                                                                                                                                                                                                                      |
| `libgmp10`                         | `2:6.3.0+dfsg-2ubuntu6.1`      | deb          | GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-3, LGPL-3+                                                                                                                                                                                                                                                                    |
| `libgnutls30t64`                   | `3.8.3-1.1ubuntu3.6`           | deb          | Apache-2.0, BSD-3-Clause, CC0, Expat, GFDL-1.3, GPL, GPL-3, GPLv3+, LGPL, LGPL-3, LGPLv2.1+, LGPLv3+_or_GPLv2+, The                                                                                                                                                                                              |
| `libgpg-error0`                    | `1.47-3build2.1`               | deb          | BSD-3-clause, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, g10-permissive                                                                                                                                                                                                                                                 |
| `libhogweed6t64`                   | `3.9.1-2.2build1.1`            | deb          | Expat, GAP, GPL, GPL-2, GPL-2+, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-3+, public-domain                                                                                                                                                                                                                            |
| `libidn2-0`                        | `2.3.7-2build1.1`              | deb          | GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-3, LGPL-3+, Unicode                                                                                                                                                                                                                                                           |
| `liblz4-1`                         | `1.9.4-1build1.1`              | deb          | BSD-2-clause, GPL-2, GPL-2+                                                                                                                                                                                                                                                                                      |
| `liblzma5`                         | `5.6.1+really5.4.5-1ubuntu0.3` | deb          | Autoconf, GPL-2, GPL-2+, GPL-3, LGPL-2, LGPL-2.1, LGPL-2.1+, PD, PD-debian, config-h, noderivs, permissive-fsf, permissive-nowarranty, probably-PD                                                                                                                                                               |
| `libmd0`                           | `1.1.0-2build1.1`              | deb          | BSD-2-clause, BSD-2-clause-NetBSD, BSD-3-clause, BSD-3-clause-Aaron-D-Gifford, Beerware, ISC, public-domain-md4, public-domain-md5, public-domain-sha1                                                                                                                                                           |
| `libmount1`                        | `2.39.3-9ubuntu6.6`            | deb          | BSD-3-clause, BSD-4-clause, BSLA, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                  |
| `libncursesw6`                     | `6.4+20240113-1ubuntu2.2`      | deb          | BSD-3-clause, MIT/X11, X11                                                                                                                                                                                                                                                                                       |
| `libnettle8t64`                    | `3.9.1-2.2build1.1`            | deb          | Expat, GAP, GPL, GPL-2, GPL-2+, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-3+, public-domain                                                                                                                                                                                                                            |
| `libnpth0t64`                      | `1.6-3.1build1`                | deb          | LGPL-2.1, LGPL-2.1+                                                                                                                                                                                                                                                                                              |
| `libp11-kit0`                      | `0.25.3-4ubuntu2.2`            | deb          | Apache-2.0, BSD-3-clause, FSFAP, FSFULLR, GPL-2+, GPL-3+, ISC, LGPL-2.1, LGPL-2.1+, X11, customFSFUL, customFSFULLRWD                                                                                                                                                                                            |
| `libpam-modules`                   | `1.5.3-5ubuntu5.7`             | deb          | BSD-3-clause, BSD-tcp_wrappers, Beerware, GPL, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-2, LGPL-2+, public-domain                                                                                                                                                                                                      |
| `libpam-modules-bin`               | `1.5.3-5ubuntu5.7`             | deb          | BSD-3-clause, BSD-tcp_wrappers, Beerware, GPL, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-2, LGPL-2+, public-domain                                                                                                                                                                                                      |
| `libpam-runtime`                   | `1.5.3-5ubuntu5.7`             | deb          | BSD-3-clause, BSD-tcp_wrappers, Beerware, GPL, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-2, LGPL-2+, public-domain                                                                                                                                                                                                      |
| `libpam0g`                         | `1.5.3-5ubuntu5.7`             | deb          | BSD-3-clause, BSD-tcp_wrappers, Beerware, GPL, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-2, LGPL-2+, public-domain                                                                                                                                                                                                      |
| `libpcre2-8-0`                     | `10.42-4ubuntu2.1`             | deb          | BSD-2-clause, BSD-3-clause, BSD-3-clause-Cambridge, X11, public-domain                                                                                                                                                                                                                                           |
| `libpng16-16t64`                   | `1.6.43-5ubuntu0.7`            | deb          | Apache-2.0, BSD-3-clause, BSD-like-with-advertising-clause, GPL-2, GPL-2+, expat, libpng                                                                                                                                                                                                                         |
| `libproc2-0`                       | `2:4.0.4-4ubuntu3.3`           | deb          | GPL-2, GPL-2.0+, LGPL-2, LGPL-2.0+, LGPL-2.1, LGPL-2.1+                                                                                                                                                                                                                                                          |
| `libseccomp2`                      | `2.5.5-1ubuntu3.1`             | deb          | LGPL-2.1                                                                                                                                                                                                                                                                                                         |
| `libselinux1`                      | `3.5-2ubuntu2.1`               | deb          | GPL-2, public-domain                                                                                                                                                                                                                                                                                             |
| `libsemanage-common`               | `3.5-1build5`                  | deb          | GPL-2, LGPL-2.1, LGPL-2.1+                                                                                                                                                                                                                                                                                       |
| `libsemanage2`                     | `3.5-1build5`                  | deb          | GPL-2, LGPL-2.1, LGPL-2.1+                                                                                                                                                                                                                                                                                       |
| `libsepol2`                        | `3.5-2build1`                  | deb          | GPL-2, GPL-2+, LGPL-2.1, LGPL-2.1+, Zlib                                                                                                                                                                                                                                                                         |
| `libsmartcols1`                    | `2.39.3-9ubuntu6.6`            | deb          | BSD-3-clause, BSD-4-clause, BSLA, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                  |
| `libss2`                           | `1.47.0-2.4~exp1ubuntu4.1`     | deb          | Apache-2, Apache-2.0, BSD-3-Clause, GPL, GPL-2, GPL-2+, ISC, Kazlib, LGPL-2, Latex2e                                                                                                                                                                                                                             |
| `libssl3t64`                       | `3.0.13-0ubuntu3.16`           | deb          | Apache-2.0, Artistic, GPL-1, GPL-1+                                                                                                                                                                                                                                                                              |
| `libstdc++6`                       | `14.2.0-4ubuntu2~24.04.1`      | deb          | Artistic, GFDL-1.2, GPL, GPL-3, LGPL                                                                                                                                                                                                                                                                             |
| `libsystemd0`                      | `255.4-1ubuntu8.17`            | deb          | CC0-1.0, Expat, GPL-2, GPL-2+, LGPL-2.1, LGPL-2.1+, public-domain                                                                                                                                                                                                                                                |
| `libtasn1-6`                       | `4.19.0-3ubuntu0.24.04.2`      | deb          | GFDL-1.3, GPL-3, LGPL, LGPL-2.1                                                                                                                                                                                                                                                                                  |
| `libtinfo6`                        | `6.4+20240113-1ubuntu2.2`      | deb          | BSD-3-clause, MIT/X11, X11                                                                                                                                                                                                                                                                                       |
| `libudev1`                         | `255.4-1ubuntu8.17`            | deb          | CC0-1.0, Expat, GPL-2, GPL-2+, LGPL-2.1, LGPL-2.1+, public-domain                                                                                                                                                                                                                                                |
| `libunistring5`                    | `1.1-2build1.1`                | deb          | FreeSoftware, GFDL-1.2, GFDL-NIV-1.2+, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-3, LGPL-3+, X11                                                                                                                                                                                                                        |
| `libuuid1`                         | `2.39.3-9ubuntu6.6`            | deb          | BSD-3-clause, BSD-4-clause, BSLA, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                  |
| `libxxhash0`                       | `0.8.2-2build1`                | deb          | BSD-2-clause, GPL-2, GPL-2+                                                                                                                                                                                                                                                                                      |
| `libzstd1`                         | `1.5.5+dfsg2-2build1.1`        | deb          | BSD-3-clause, Expat, GPL-2, zlib                                                                                                                                                                                                                                                                                 |
| `locales`                          | `2.39-0ubuntu8.9`              | deb          | GFDL-1.3, GPL-2, LGPL-2.1                                                                                                                                                                                                                                                                                        |
| `log4j-api`                        | `2.26.1`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `log4j-core`                       | `2.26.1`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `log4j-jul`                        | `2.26.1`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `log4j-slf4j2-impl`                | `2.26.1`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `login`                            | `1:4.13+dfsg1-4ubuntu3.2`      | deb          | BSD-3-clause, GPL-1, GPL-2, GPL-2+, public-domain                                                                                                                                                                                                                                                                |
| `logsave`                          | `1.47.0-2.4~exp1ubuntu4.1`     | deb          | Apache-2, Apache-2.0, BSD-3-Clause, GPL, GPL-2, GPL-2+, ISC, Kazlib, LGPL-2, Latex2e                                                                                                                                                                                                                             |
| `mawk`                             | `1.3.4.20240123-1build1`       | deb          | CC-BY-3.0, GPL-2, GPL-2.0-only, X11                                                                                                                                                                                                                                                                              |
| `mount`                            | `2.39.3-9ubuntu6.6`            | deb          | BSD-3-clause, BSD-4-clause, BSLA, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                  |
| `ncurses-base`                     | `6.4+20240113-1ubuntu2.2`      | deb          | BSD-3-clause, MIT/X11, X11                                                                                                                                                                                                                                                                                       |
| `ncurses-bin`                      | `6.4+20240113-1ubuntu2.2`      | deb          | BSD-3-clause, MIT/X11, X11                                                                                                                                                                                                                                                                                       |
| `net.opengis.ows`                  | `35.2`                         | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `object-copier`                    | `1.2.0`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `openssl`                          | `3.0.13-0ubuntu3.16`           | deb          | Apache-2.0, Artistic, GPL-1, GPL-1+                                                                                                                                                                                                                                                                              |
| `org.eclipse.emf.common`           | `2.15.0-SNAPSHOT`              | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `org.eclipse.emf.ecore`            | `2.15.0-SNAPSHOT`              | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `org.eclipse.emf.ecore.xmi`        | `2.15.0-SNAPSHOT`              | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `org.w3.xlink`                     | `35.2`                         | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `p11-kit`                          | `0.25.3-4ubuntu2.2`            | deb          | Apache-2.0, BSD-3-clause, FSFAP, FSFULLR, GPL-2+, GPL-3+, ISC, LGPL-2.1, LGPL-2.1+, X11, customFSFUL, customFSFULLRWD                                                                                                                                                                                            |
| `p11-kit-modules`                  | `0.25.3-4ubuntu2.2`            | deb          | Apache-2.0, BSD-3-clause, FSFAP, FSFULLR, GPL-2+, GPL-3+, ISC, LGPL-2.1, LGPL-2.1+, X11, customFSFUL, customFSFULLRWD                                                                                                                                                                                            |
| `passwd`                           | `1:4.13+dfsg1-4ubuntu3.2`      | deb          | BSD-3-clause, GPL-1, GPL-2, GPL-2+, public-domain                                                                                                                                                                                                                                                                |
| `perl-base`                        | `5.38.2-3.2ubuntu0.6`          | deb          | Artistic, Artistic-2, Artistic-dist, BSD-3-clause, BSD-3-clause-GENERIC, BSD-3-clause-with-weird-numbering, BSD-4-clause-POWERDOG, BZIP, DONT-CHANGE-THE-GPL, Expat, FSFAP, GPL-1, GPL-1+, GPL-2, GPL-2+, GPL-3+-WITH-BISON-EXCEPTION, LGPL-2.1, REGCOMP, REGCOMP,, SDBM-PUBLIC-DOMAIN, TEXT-TABS, Unicode, ZLIB |
| `picocli`                          | `4.7.7`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `postgresql`                       | `42.7.14`                      | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `procps`                           | `2:4.0.4-4ubuntu3.3`           | deb          | GPL-2, GPL-2.0+, LGPL-2, LGPL-2.0+, LGPL-2.1, LGPL-2.1+                                                                                                                                                                                                                                                          |
| `relaxng-datatype`                 | `4.0.9`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `Saxon-HE`                         | `13.1`                         | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `sed`                              | `4.9-2ubuntu0.24.04.1`         | deb          | BSD-4-clause-UC, BSL-1, GFDL-1.3, GFDL-NIV-1.3+, GPL-3, GPL-3+, ISC, X11, pcre                                                                                                                                                                                                                                   |
| `sensible-utils`                   | `0.0.22`                       | deb          | All-permissive, BSD-2-clause, GPL-2, GPL-2+, configure, installsh                                                                                                                                                                                                                                                |
| `si-quantity`                      | `2.1`                          | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `si-units`                         | `2.1`                          | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `slf4j-api`                        | `2.0.20`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `sqlbuilder`                       | `3.2.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `stax2-api`                        | `4.3.1`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `systems-common`                   | `2.1`                          | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `systems-quantity`                 | `2.1`                          | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `sysvinit-utils`                   | `3.08-6ubuntu3`                | deb          | GPL-2, GPL-2.0, GPL-2.0+, GPL-3, GPL-3.0, LGPL-2.1, LGPL-2.1+                                                                                                                                                                                                                                                    |
| `tar`                              | `1.35+dfsg-3ubuntu0.4`         | deb          | GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+                                                                                                                                                                                                                                               |
| `tika-core`                        | `4.1.0`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `tika-serialization`               | `4.1.0`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `tomcat-jdbc`                      | `11.0.27-module`               | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `tomcat-juli`                      | `11.0.27`                      | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `tzdata`                           | `2026e-0ubuntu0.24.04.1`       | deb          | ICU, public-domain                                                                                                                                                                                                                                                                                               |
| `ubuntu-keyring`                   | `2023.11.28.1`                 | deb          | GPL                                                                                                                                                                                                                                                                                                              |
| `unit-api`                         | `2.2`                          | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `unminimize`                       | `0.2.1`                        | deb          | GPL-2, GPL-2.0+                                                                                                                                                                                                                                                                                                  |
| `uom-lib-common`                   | `2.2`                          | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `util-linux`                       | `2.39.3-9ubuntu6.6`            | deb          | BSD-3-clause, BSD-4-clause, BSLA, GPL-2, GPL-2+, GPL-3, GPL-3+, LGPL, LGPL-2, LGPL-2+, LGPL-2.1, LGPL-2.1+, LGPL-3, LGPL-3+, MIT, public-domain                                                                                                                                                                  |
| `woodstox-core`                    | `7.3.0`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `xal-objects`                      | `2.1.0`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `xml-objects`                      | `2.0.2`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `xmlresolver`                      | `6.1.0`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `xmlresolver`                      | `6.1.0-data`                   | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `xsdlib`                           | `2022.7`                       | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `xsom`                             | `4.0.9`                        | java-archive | Unknown                                                                                                                                                                                                                                                                                                          |
| `zlib1g`                           | `1:1.3.dfsg-3.1ubuntu2.2`      | deb          | Zlib                                                                                                                                                                                                                                                                                                             |

### EPSq server audit build

Image: `epsq-license-audit-server:latest`; image ID: `sha256:a91a4224cef4e730f94a67ed5741aac42faf665dd5c6f9974b7b9068040a8a37`. Scanner found 264 entries, 0 with no licence metadata.

| Component                            | Version       | Type | Licence metadata                              |
| ------------------------------------ | ------------- | ---- | --------------------------------------------- |
| `@epsq/core`                         | `0.0.0`       | npm  | Apache-2.0                                    |
| `@epsq/db`                           | `0.0.0`       | npm  | Apache-2.0                                    |
| `@epsq/geometry`                     | `0.0.0`       | npm  | Apache-2.0                                    |
| `@epsq/schema`                       | `0.0.0`       | npm  | Apache-2.0                                    |
| `@epsq/server`                       | `0.0.0`       | npm  | Apache-2.0                                    |
| `@epsq/validation`                   | `0.0.0`       | npm  | Apache-2.0                                    |
| `@epsq/web`                          | `0.0.0`       | npm  | Apache-2.0                                    |
| `@hono/node-server`                  | `2.1.11`      | npm  | MIT                                           |
| `@isaacs/cliui`                      | `8.0.2`       | npm  | ISC                                           |
| `@isaacs/fs-minipass`                | `4.0.1`       | npm  | ISC                                           |
| `@isaacs/fs-minipass`                | `4.0.1`       | npm  | ISC                                           |
| `@isaacs/string-locale-compare`      | `1.1.0`       | npm  | ISC                                           |
| `@npmcli/agent`                      | `3.0.0`       | npm  | ISC                                           |
| `@npmcli/arborist`                   | `8.0.5`       | npm  | ISC                                           |
| `@npmcli/config`                     | `9.0.0`       | npm  | ISC                                           |
| `@npmcli/fs`                         | `4.0.0`       | npm  | ISC                                           |
| `@npmcli/git`                        | `6.0.3`       | npm  | ISC                                           |
| `@npmcli/installed-package-contents` | `3.0.0`       | npm  | ISC                                           |
| `@npmcli/map-workspaces`             | `4.0.2`       | npm  | ISC                                           |
| `@npmcli/metavuln-calculator`        | `8.0.1`       | npm  | ISC                                           |
| `@npmcli/name-from-folder`           | `3.0.0`       | npm  | ISC                                           |
| `@npmcli/node-gyp`                   | `4.0.0`       | npm  | ISC                                           |
| `@npmcli/package-json`               | `6.2.0`       | npm  | ISC                                           |
| `@npmcli/promise-spawn`              | `8.0.3`       | npm  | ISC                                           |
| `@npmcli/query`                      | `4.0.1`       | npm  | ISC                                           |
| `@npmcli/redact`                     | `3.2.2`       | npm  | ISC                                           |
| `@npmcli/run-script`                 | `9.1.0`       | npm  | ISC                                           |
| `@pkgjs/parseargs`                   | `0.11.0`      | npm  | MIT                                           |
| `@sigstore/bundle`                   | `3.1.0`       | npm  | Apache-2.0                                    |
| `@sigstore/core`                     | `2.0.0`       | npm  | Apache-2.0                                    |
| `@sigstore/protobuf-specs`           | `0.4.3`       | npm  | Apache-2.0                                    |
| `@sigstore/sign`                     | `3.1.0`       | npm  | Apache-2.0                                    |
| `@sigstore/tuf`                      | `3.1.1`       | npm  | Apache-2.0                                    |
| `@sigstore/verify`                   | `2.1.1`       | npm  | Apache-2.0                                    |
| `@tufjs/canonical-json`              | `2.0.0`       | npm  | MIT                                           |
| `@tufjs/models`                      | `3.0.1`       | npm  | MIT                                           |
| `abbrev`                             | `3.0.1`       | npm  | ISC                                           |
| `abbrev`                             | `4.0.0`       | npm  | ISC                                           |
| `agent-base`                         | `7.1.4`       | npm  | MIT                                           |
| `alpine-baselayout`                  | `3.7.2-r1`    | apk  | GPL-2.0-only                                  |
| `alpine-baselayout-data`             | `3.7.2-r1`    | apk  | GPL-2.0-only                                  |
| `alpine-keys`                        | `2.6-r0`      | apk  | MIT                                           |
| `alpine-release`                     | `3.24.4-r0`   | apk  | MIT                                           |
| `ansi-regex`                         | `5.0.1`       | npm  | MIT                                           |
| `ansi-regex`                         | `6.2.2`       | npm  | MIT                                           |
| `ansi-regex`                         | `6.2.2`       | npm  | MIT                                           |
| `ansi-styles`                        | `4.3.0`       | npm  | MIT                                           |
| `ansi-styles`                        | `6.2.3`       | npm  | MIT                                           |
| `apk-tools`                          | `3.0.9-r0`    | apk  | GPL-2.0-only                                  |
| `aproba`                             | `2.1.0`       | npm  | ISC                                           |
| `archy`                              | `1.0.0`       | npm  | MIT                                           |
| `balanced-match`                     | `1.0.2`       | npm  | MIT                                           |
| `bin-links`                          | `5.0.0`       | npm  | ISC                                           |
| `binary-extensions`                  | `2.3.0`       | npm  | MIT                                           |
| `brace-expansion`                    | `2.0.2`       | npm  | MIT                                           |
| `busybox`                            | `1.37.0-r31`  | apk  | GPL-2.0-only                                  |
| `busybox-binsh`                      | `1.37.0-r31`  | apk  | GPL-2.0-only                                  |
| `ca-certificates-bundle`             | `20261020-r0` | apk  | MPL-2.0, AND, MIT                             |
| `cacache`                            | `19.0.1`      | npm  | ISC                                           |
| `chalk`                              | `5.6.2`       | npm  | MIT                                           |
| `chownr`                             | `3.0.0`       | npm  | BlueOak-1.0.0                                 |
| `chownr`                             | `3.0.0`       | npm  | BlueOak-1.0.0                                 |
| `ci-info`                            | `4.4.0`       | npm  | MIT                                           |
| `cidr-regex`                         | `4.1.3`       | npm  | BSD-2-Clause                                  |
| `cli-columns`                        | `4.0.0`       | npm  | MIT                                           |
| `cmd-shim`                           | `7.0.0`       | npm  | ISC                                           |
| `color-convert`                      | `2.0.1`       | npm  | MIT                                           |
| `color-name`                         | `1.1.4`       | npm  | MIT                                           |
| `common-ancestor-path`               | `1.0.1`       | npm  | ISC                                           |
| `confbox`                            | `0.3.2`       | npm  | MIT                                           |
| `corepack`                           | `0.36.0`      | npm  | MIT                                           |
| `cross-spawn`                        | `7.0.6`       | npm  | MIT                                           |
| `cssesc`                             | `3.0.0`       | npm  | MIT                                           |
| `debug`                              | `4.4.3`       | npm  | MIT                                           |
| `diff`                               | `5.2.2`       | npm  | BSD-3-Clause                                  |
| `earcut`                             | `3.2.4`       | npm  | ISC                                           |
| `eastasianwidth`                     | `0.2.0`       | npm  | MIT                                           |
| `emoji-regex`                        | `8.0.0`       | npm  | MIT                                           |
| `emoji-regex`                        | `9.2.2`       | npm  | MIT                                           |
| `emoji-regex`                        | `9.2.2`       | npm  | MIT                                           |
| `encoding`                           | `0.1.13`      | npm  | MIT                                           |
| `env-paths`                          | `2.2.1`       | npm  | MIT                                           |
| `env-paths`                          | `2.2.1`       | npm  | MIT                                           |
| `err-code`                           | `2.0.3`       | npm  | MIT                                           |
| `exponential-backoff`                | `3.1.3`       | npm  | Apache-2.0                                    |
| `exponential-backoff`                | `3.1.3`       | npm  | Apache-2.0                                    |
| `fastest-levenshtein`                | `1.0.16`      | npm  | MIT                                           |
| `fdir`                               | `6.5.0`       | npm  | MIT                                           |
| `fdir`                               | `6.5.0`       | npm  | MIT                                           |
| `foreground-child`                   | `3.3.1`       | npm  | ISC                                           |
| `fs-minipass`                        | `3.0.3`       | npm  | ISC                                           |
| `get-pnpm`                           | `0.1.0`       | npm  | MIT                                           |
| `glob`                               | `10.5.0`      | npm  | ISC                                           |
| `graceful-fs`                        | `4.2.11`      | npm  | ISC                                           |
| `graceful-fs`                        | `4.2.12`      | npm  | BlueOak-1.0.0                                 |
| `hono`                               | `4.13.23`     | npm  | MIT                                           |
| `hosted-git-info`                    | `8.1.0`       | npm  | ISC                                           |
| `http-cache-semantics`               | `4.2.0`       | npm  | BSD-2-Clause                                  |
| `http-proxy-agent`                   | `7.0.2`       | npm  | MIT                                           |
| `https-proxy-agent`                  | `7.0.6`       | npm  | MIT                                           |
| `iconv-lite`                         | `0.6.3`       | npm  | MIT                                           |
| `ignore-walk`                        | `7.0.0`       | npm  | ISC                                           |
| `imurmurhash`                        | `0.1.4`       | npm  | MIT                                           |
| `ini`                                | `5.0.0`       | npm  | ISC                                           |
| `init-package-json`                  | `7.0.2`       | npm  | ISC                                           |
| `ip-address`                         | `10.1.0`      | npm  | MIT                                           |
| `ip-regex`                           | `5.0.0`       | npm  | MIT                                           |
| `is-cidr`                            | `5.1.1`       | npm  | BSD-2-Clause                                  |
| `is-fullwidth-code-point`            | `3.0.0`       | npm  | MIT                                           |
| `isexe`                              | `2.0.0`       | npm  | ISC                                           |
| `isexe`                              | `3.1.5`       | npm  | BlueOak-1.0.0                                 |
| `isexe`                              | `4.0.0`       | npm  | BlueOak-1.0.0                                 |
| `jackspeak`                          | `3.4.3`       | npm  | BlueOak-1.0.0                                 |
| `json-parse-even-better-errors`      | `4.0.0`       | npm  | MIT                                           |
| `json-stringify-nice`                | `1.1.4`       | npm  | ISC                                           |
| `jsonparse`                          | `1.3.1`       | npm  | MIT                                           |
| `just-diff`                          | `6.0.2`       | npm  | MIT                                           |
| `just-diff-apply`                    | `5.5.0`       | npm  | MIT                                           |
| `libapk`                             | `3.0.9-r0`    | apk  | GPL-2.0-only                                  |
| `libatomic`                          | `15.2.0-r5`   | apk  | GPL-2.0-or-later, AND, LGPL-2.1-or-later      |
| `libcrypto3`                         | `3.5.9-r0`    | apk  | Apache-2.0                                    |
| `libgcc`                             | `15.2.0-r5`   | apk  | GPL-2.0-or-later, AND, LGPL-2.1-or-later      |
| `libnpmaccess`                       | `9.0.0`       | npm  | ISC                                           |
| `libnpmdiff`                         | `7.0.5`       | npm  | ISC                                           |
| `libnpmexec`                         | `9.0.5`       | npm  | ISC                                           |
| `libnpmfund`                         | `6.0.5`       | npm  | ISC                                           |
| `libnpmhook`                         | `11.0.0`      | npm  | ISC                                           |
| `libnpmorg`                          | `7.0.0`       | npm  | ISC                                           |
| `libnpmpack`                         | `8.0.5`       | npm  | ISC                                           |
| `libnpmpublish`                      | `10.0.2`      | npm  | ISC                                           |
| `libnpmsearch`                       | `8.0.0`       | npm  | ISC                                           |
| `libnpmteam`                         | `7.0.0`       | npm  | ISC                                           |
| `libnpmversion`                      | `7.0.0`       | npm  | ISC                                           |
| `libssl3`                            | `3.5.9-r0`    | apk  | Apache-2.0                                    |
| `libstdc++`                          | `15.2.0-r5`   | apk  | GPL-2.0-or-later, AND, LGPL-2.1-or-later      |
| `lru-cache`                          | `10.4.3`      | npm  | ISC                                           |
| `make-fetch-happen`                  | `14.0.3`      | npm  | ISC                                           |
| `minimatch`                          | `9.0.9`       | npm  | ISC                                           |
| `minipass`                           | `3.3.6`       | npm  | ISC                                           |
| `minipass`                           | `3.3.6`       | npm  | ISC                                           |
| `minipass`                           | `3.3.6`       | npm  | ISC                                           |
| `minipass`                           | `7.1.3`       | npm  | BlueOak-1.0.0                                 |
| `minipass`                           | `7.1.3`       | npm  | BlueOak-1.0.0                                 |
| `minipass-collect`                   | `2.0.1`       | npm  | ISC                                           |
| `minipass-fetch`                     | `4.0.1`       | npm  | MIT                                           |
| `minipass-flush`                     | `1.0.5`       | npm  | ISC                                           |
| `minipass-pipeline`                  | `1.2.4`       | npm  | ISC                                           |
| `minipass-sized`                     | `1.0.3`       | npm  | ISC                                           |
| `minizlib`                           | `3.1.0`       | npm  | MIT                                           |
| `minizlib`                           | `3.1.0`       | npm  | MIT                                           |
| `ms`                                 | `2.1.3`       | npm  | MIT                                           |
| `musl`                               | `1.2.6-r3`    | apk  | MIT                                           |
| `musl-utils`                         | `1.2.6-r3`    | apk  | MIT, AND, BSD-2-Clause, AND, GPL-2.0-or-later |
| `mute-stream`                        | `2.0.0`       | npm  | ISC                                           |
| `negotiator`                         | `1.0.0`       | npm  | MIT                                           |
| `node-gyp`                           | `11.5.0`      | npm  | MIT                                           |
| `node-gyp`                           | `12.3.0`      | npm  | MIT                                           |
| `nopt`                               | `8.1.0`       | npm  | ISC                                           |
| `nopt`                               | `9.0.0`       | npm  | ISC                                           |
| `normalize-package-data`             | `7.0.1`       | npm  | BSD-2-Clause                                  |
| `npm`                                | `10.9.9`      | npm  | Artistic-2.0                                  |
| `npm-audit-report`                   | `6.0.0`       | npm  | ISC                                           |
| `npm-bundled`                        | `4.0.0`       | npm  | ISC                                           |
| `npm-install-checks`                 | `7.1.2`       | npm  | BSD-2-Clause                                  |
| `npm-normalize-package-bin`          | `4.0.0`       | npm  | ISC                                           |
| `npm-package-arg`                    | `12.0.2`      | npm  | ISC                                           |
| `npm-packlist`                       | `9.0.0`       | npm  | ISC                                           |
| `npm-pick-manifest`                  | `10.0.0`      | npm  | ISC                                           |
| `npm-profile`                        | `11.0.1`      | npm  | ISC                                           |
| `npm-registry-fetch`                 | `18.0.2`      | npm  | ISC                                           |
| `npm-user-validate`                  | `3.0.0`       | npm  | BSD-2-Clause                                  |
| `p-map`                              | `7.0.4`       | npm  | MIT                                           |
| `package-json-from-dist`             | `1.0.1`       | npm  | BlueOak-1.0.0                                 |
| `pacote`                             | `19.0.2`      | npm  | ISC                                           |
| `pacote`                             | `20.0.1`      | npm  | ISC                                           |
| `parse-conflict-json`                | `4.0.0`       | npm  | ISC                                           |
| `path-key`                           | `3.1.1`       | npm  | MIT                                           |
| `path-scurry`                        | `1.11.1`      | npm  | BlueOak-1.0.0                                 |
| `pg`                                 | `8.23.1`      | npm  | MIT                                           |
| `pg-cloudflare`                      | `1.4.1`       | npm  | MIT                                           |
| `pg-connection-string`               | `2.14.1`      | npm  | MIT                                           |
| `pg-int8`                            | `1.0.1`       | npm  | ISC                                           |
| `pg-pool`                            | `3.14.0`      | npm  | MIT                                           |
| `pg-protocol`                        | `1.16.1`      | npm  | MIT                                           |
| `pg-types`                           | `2.2.0`       | npm  | MIT                                           |
| `pgpass`                             | `1.0.5`       | npm  | MIT                                           |
| `picomatch`                          | `4.0.3`       | npm  | MIT                                           |
| `picomatch`                          | `4.0.7`       | npm  | MIT                                           |
| `pnpm`                               | `12.26.0`     | npm  | MIT                                           |
| `postcss-selector-parser`            | `7.1.1`       | npm  | MIT                                           |
| `postgres-array`                     | `2.0.0`       | npm  | MIT                                           |
| `postgres-bytea`                     | `1.0.1`       | npm  | MIT                                           |
| `postgres-date`                      | `1.0.7`       | npm  | MIT                                           |
| `postgres-interval`                  | `1.2.0`       | npm  | MIT                                           |
| `proc-log`                           | `5.0.0`       | npm  | ISC                                           |
| `proc-log`                           | `6.1.0`       | npm  | ISC                                           |
| `proggy`                             | `3.0.0`       | npm  | ISC                                           |
| `promise-all-reject-late`            | `1.0.1`       | npm  | ISC                                           |
| `promise-call-limit`                 | `3.0.2`       | npm  | ISC                                           |
| `promise-retry`                      | `2.0.1`       | npm  | MIT                                           |
| `promzard`                           | `2.0.0`       | npm  | ISC                                           |
| `qrcode-terminal`                    | `0.12.0`      | npm  | Apache 2.0                                    |
| `read`                               | `4.1.0`       | npm  | ISC                                           |
| `read-cmd-shim`                      | `5.0.0`       | npm  | ISC                                           |
| `read-package-json-fast`             | `4.0.0`       | npm  | ISC                                           |
| `retry`                              | `0.12.0`      | npm  | MIT                                           |
| `safer-buffer`                       | `2.1.2`       | npm  | MIT                                           |
| `scanelf`                            | `1.3.9-r1`    | apk  | GPL-2.0-only                                  |
| `semver`                             | `7.7.4`       | npm  | ISC                                           |
| `semver`                             | `7.8.6`       | npm  | ISC                                           |
| `shebang-command`                    | `2.0.0`       | npm  | MIT                                           |
| `shebang-regex`                      | `3.0.0`       | npm  | MIT                                           |
| `signal-exit`                        | `4.1.0`       | npm  | ISC                                           |
| `sigstore`                           | `3.1.0`       | npm  | Apache-2.0                                    |
| `smart-buffer`                       | `4.2.0`       | npm  | MIT                                           |
| `socks`                              | `2.8.7`       | npm  | MIT                                           |
| `socks-proxy-agent`                  | `8.0.5`       | npm  | MIT                                           |
| `spdx-correct`                       | `3.2.0`       | npm  | Apache-2.0                                    |
| `spdx-exceptions`                    | `2.5.0`       | npm  | CC-BY-3.0                                     |
| `spdx-expression-parse`              | `3.0.1`       | npm  | MIT                                           |
| `spdx-expression-parse`              | `3.0.1`       | npm  | MIT                                           |
| `spdx-expression-parse`              | `4.0.0`       | npm  | MIT                                           |
| `spdx-license-ids`                   | `3.0.23`      | npm  | CC0-1.0                                       |
| `split2`                             | `4.2.0`       | npm  | ISC                                           |
| `ssl_client`                         | `1.37.0-r31`  | apk  | GPL-2.0-only                                  |
| `ssri`                               | `12.0.0`      | npm  | ISC                                           |
| `string-width`                       | `4.2.3`       | npm  | MIT                                           |
| `string-width`                       | `4.2.3`       | npm  | MIT                                           |
| `string-width`                       | `5.1.2`       | npm  | MIT                                           |
| `string-width`                       | `5.1.2`       | npm  | MIT                                           |
| `strip-ansi`                         | `6.0.1`       | npm  | MIT                                           |
| `strip-ansi`                         | `6.0.1`       | npm  | MIT                                           |
| `strip-ansi`                         | `7.2.0`       | npm  | MIT                                           |
| `strip-ansi`                         | `7.2.0`       | npm  | MIT                                           |
| `supports-color`                     | `9.4.0`       | npm  | MIT                                           |
| `tar`                                | `7.5.22`      | npm  | BlueOak-1.0.0                                 |
| `tar`                                | `7.5.24`      | npm  | BlueOak-1.0.0                                 |
| `text-table`                         | `0.2.0`       | npm  | MIT                                           |
| `tiny-relative-date`                 | `1.3.0`       | npm  | MIT                                           |
| `tinyglobby`                         | `0.2.15`      | npm  | MIT                                           |
| `tinyglobby`                         | `0.2.17`      | npm  | MIT                                           |
| `treeverse`                          | `3.0.0`       | npm  | ISC                                           |
| `tuf-js`                             | `3.1.0`       | npm  | MIT                                           |
| `undici`                             | `7.30.2`      | npm  | MIT                                           |
| `unique-filename`                    | `4.0.0`       | npm  | ISC                                           |
| `unique-slug`                        | `5.0.0`       | npm  | ISC                                           |
| `util-deprecate`                     | `1.0.2`       | npm  | MIT                                           |
| `validate-npm-package-license`       | `3.0.4`       | npm  | Apache-2.0                                    |
| `validate-npm-package-name`          | `6.0.2`       | npm  | ISC                                           |
| `walk-up-path`                       | `3.0.1`       | npm  | ISC                                           |
| `which`                              | `2.0.2`       | npm  | ISC                                           |
| `which`                              | `5.0.0`       | npm  | ISC                                           |
| `which`                              | `6.0.1`       | npm  | ISC                                           |
| `wrap-ansi`                          | `7.0.0`       | npm  | MIT                                           |
| `wrap-ansi`                          | `8.1.0`       | npm  | MIT                                           |
| `write-file-atomic`                  | `6.0.0`       | npm  | ISC                                           |
| `xtend`                              | `4.0.2`       | npm  | MIT                                           |
| `yallist`                            | `4.0.0`       | npm  | ISC                                           |
| `yallist`                            | `4.0.0`       | npm  | ISC                                           |
| `yallist`                            | `4.0.0`       | npm  | ISC                                           |
| `yallist`                            | `5.0.0`       | npm  | BlueOak-1.0.0                                 |
| `yallist`                            | `5.0.0`       | npm  | BlueOak-1.0.0                                 |
| `yarn`                               | `1.22.22`     | npm  | BSD-2-Clause                                  |
| `zlib`                               | `1.3.2-r1`    | apk  | Zlib                                          |

### EPSq web audit build

Image: `epsq-license-audit-web:latest`; image ID: `sha256:e15b83eef243d3d9e215c28e53a6002f161a9f1157be8ec3ce6f8018eabaa9e7`. Scanner found 71 entries, 0 with no licence metadata.

| Component                   | Version            | Type | Licence metadata                                                              |
| --------------------------- | ------------------ | ---- | ----------------------------------------------------------------------------- |
| `alpine-baselayout`         | `3.7.2-r1`         | apk  | GPL-2.0-only                                                                  |
| `alpine-baselayout-data`    | `3.7.2-r1`         | apk  | GPL-2.0-only                                                                  |
| `alpine-keys`               | `2.6-r0`           | apk  | MIT                                                                           |
| `alpine-release`            | `3.24.4-r0`        | apk  | MIT                                                                           |
| `aom-libs`                  | `3.14.1-r0`        | apk  | BSD-2-Clause, AND, custom                                                     |
| `apk-tools`                 | `3.0.9-r0`         | apk  | GPL-2.0-only                                                                  |
| `brotli-libs`               | `1.2.1-r0`         | apk  | MIT                                                                           |
| `busybox`                   | `1.37.0-r31`       | apk  | GPL-2.0-only                                                                  |
| `busybox-binsh`             | `1.37.0-r31`       | apk  | GPL-2.0-only                                                                  |
| `c-ares`                    | `1.34.9-r0`        | apk  | MIT                                                                           |
| `ca-certificates`           | `20261020-r0`      | apk  | MPL-2.0, AND, MIT                                                             |
| `ca-certificates-bundle`    | `20261020-r0`      | apk  | MPL-2.0, AND, MIT                                                             |
| `curl`                      | `8.23.0-r0`        | apk  | curl                                                                          |
| `fontconfig`                | `2.17.1-r1`        | apk  | MIT                                                                           |
| `freetype`                  | `2.14.3-r0`        | apk  | FTL, OR, GPL-2.0-or-later                                                     |
| `geoip`                     | `1.6.12-r6`        | apk  | LGPL-2.1-or-later                                                             |
| `gettext-envsubst`          | `1.0-r0`           | apk  | GPL-3.0-or-later, AND, LGPL-2.1-or-later, AND, MIT                            |
| `libapk`                    | `3.0.9-r0`         | apk  | GPL-2.0-only                                                                  |
| `libavif`                   | `1.4.1-r0`         | apk  | BSD-2-Clause                                                                  |
| `libbsd`                    | `0.12.2-r0`        | apk  | BSD-3-Clause                                                                  |
| `libbz2`                    | `1.0.8-r6`         | apk  | bzip2-1.0.6                                                                   |
| `libcrypto3`                | `3.5.9-r1`         | apk  | Apache-2.0                                                                    |
| `libcurl`                   | `8.23.0-r0`        | apk  | curl                                                                          |
| `libdav1d`                  | `1.5.3-r0`         | apk  | BSD-2-Clause                                                                  |
| `libedit`                   | `20260508.3.1-r1`  | apk  | BSD-3-Clause                                                                  |
| `libexpat`                  | `2.10.0-r0`        | apk  | MIT                                                                           |
| `libgcc`                    | `15.2.0-r5`        | apk  | GPL-2.0-or-later, AND, LGPL-2.1-or-later                                      |
| `libgd`                     | `2.3.3-r10`        | apk  | GD                                                                            |
| `libice`                    | `1.1.2-r0`         | apk  | X11                                                                           |
| `libidn2`                   | `2.3.8-r0`         | apk  | GPL-2.0-or-later, OR, LGPL-3.0-or-later                                       |
| `libintl`                   | `1.0-r0`           | apk  | LGPL-2.1-or-later                                                             |
| `libjpeg-turbo`             | `3.1.3-r0`         | apk  | BSD-3-Clause, AND, IJG, AND, Zlib                                             |
| `libmd`                     | `1.2.0-r0`         | apk  | BSD-3-Clause, AND, BSD-2-Clause, AND, ISC, AND, Beerware, AND, Public, Domain |
| `libncursesw`               | `6.6_p20260516-r0` | apk  | X11                                                                           |
| `libpng`                    | `1.6.59-r0`        | apk  | Libpng                                                                        |
| `libpsl`                    | `0.21.5-r3`        | apk  | MIT                                                                           |
| `libsharpyuv`               | `1.6.0-r0`         | apk  | BSD-3-Clause                                                                  |
| `libsm`                     | `1.2.6-r0`         | apk  | MIT                                                                           |
| `libssl3`                   | `3.5.9-r1`         | apk  | Apache-2.0                                                                    |
| `libstdc++`                 | `15.2.0-r5`        | apk  | GPL-2.0-or-later, AND, LGPL-2.1-or-later                                      |
| `libunistring`              | `1.4.2-r0`         | apk  | GPL-2.0-or-later, OR, LGPL-3.0-or-later                                       |
| `libuuid`                   | `2.42.3-r1`        | apk  | BSD-3-Clause                                                                  |
| `libwebp`                   | `1.6.0-r0`         | apk  | BSD-3-Clause                                                                  |
| `libx11`                    | `1.8.14-r0`        | apk  | X11                                                                           |
| `libxau`                    | `1.0.12-r0`        | apk  | MIT                                                                           |
| `libxcb`                    | `1.17.0-r2`        | apk  | MIT                                                                           |
| `libxdmcp`                  | `1.1.5-r1`         | apk  | MIT                                                                           |
| `libxext`                   | `1.3.7-r0`         | apk  | MIT                                                                           |
| `libxml2`                   | `2.13.9-r3`        | apk  | MIT                                                                           |
| `libxpm`                    | `3.5.20-r0`        | apk  | X11                                                                           |
| `libxslt`                   | `1.1.43-r4`        | apk  | X11                                                                           |
| `libxt`                     | `1.3.1-r0`         | apk  | MIT                                                                           |
| `libyuv`                    | `0.0.1928-r0`      | apk  | BSD-3-Clause                                                                  |
| `musl`                      | `1.2.6-r3`         | apk  | MIT                                                                           |
| `musl-utils`                | `1.2.6-r3`         | apk  | MIT, AND, BSD-2-Clause, AND, GPL-2.0-or-later                                 |
| `ncurses-terminfo-base`     | `6.6_p20260516-r0` | apk  | X11                                                                           |
| `nghttp2-libs`              | `1.70.0-r0`        | apk  | MIT                                                                           |
| `nginx`                     | `1.30.8-r1`        | apk  | 2-clause, BSD-like, license                                                   |
| `nginx-module-acme`         | `1.30.8.0.4.2-r1`  | apk  | 2-clause, BSD-like, license                                                   |
| `nginx-module-geoip`        | `1.30.8-r1`        | apk  | 2-clause, BSD-like, license                                                   |
| `nginx-module-image-filter` | `1.30.8-r1`        | apk  | 2-clause, BSD-like, license                                                   |
| `nginx-module-njs`          | `1.30.8.1.0.2-r1`  | apk  | 2-clause, BSD-like, license                                                   |
| `nginx-module-xslt`         | `1.30.8-r1`        | apk  | 2-clause, BSD-like, license                                                   |
| `pcre2`                     | `10.49-r0`         | apk  | BSD-3-Clause                                                                  |
| `scanelf`                   | `1.3.9-r1`         | apk  | GPL-2.0-only                                                                  |
| `ssl_client`                | `1.37.0-r31`       | apk  | GPL-2.0-only                                                                  |
| `tiff`                      | `4.7.2-r0`         | apk  | libtiff                                                                       |
| `tzdata`                    | `2026f-r0`         | apk  | Public-Domain                                                                 |
| `xz-libs`                   | `5.8.4-r0`         | apk  | GPL-2.0-or-later, AND, 0BSD, AND, Public-Domain, AND, LGPL-2.1-or-later       |
| `zlib`                      | `1.3.2-r1`         | apk  | Zlib                                                                          |
| `zstd-libs`                 | `1.5.7-r2`         | apk  | BSD-3-Clause, OR, GPL-2.0-or-later                                            |

## Follow-up verification of 3DCityDB image components

Verification on 2026-12-08 of the image IDs above. The original scanner tables are kept
unchanged as observations; this section records later evidence, not a second SBOM. The
licence texts and notices referenced below are in the identified images or their exact
upstream packages. Preserve them on redistribution and verify the actual release images.

### Database image: unrecognised scanner entries

Each Debian component in this table has a copyright file inside the scanned database image
at `/usr/share/doc/<component>/copyright`. The SHA-256 fingerprints identify that evidence.
The table is a guide to the file, not a replacement for its full terms; several files cover
multiple authors or components. Checked again on 2026-12-11 in `17-3.4-5.2.0`: every file
has the fingerprint below, and `gosu --version` reports 1.17.

| Component                             | Evidence in image                            | SHA-256 of copyright file                                          |
| ------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------ |
| `fontconfig-config` 2.13.1-4.2        | `/usr/share/doc/fontconfig-config/copyright` | `b215a61cdd3e62b5b17cc28b1852c78acb3dd38be0fb30706f7efc050dba91db` |
| `libaec0` 1.0.4-1                     | `/usr/share/doc/libaec0/copyright`           | `d4db5de948df5daca9cffd24de298cda96616b0b9c66a967d0b20be664f0ebda` |
| `libarpack2` 3.8.0-1                  | `/usr/share/doc/libarpack2/copyright`        | `159ff620afea46eca7e58209fc9ac6b529200df45c1b3dc2359cb1b715f835d8` |
| `libcom-err2` 1.46.2-2                | `/usr/share/doc/libcom-err2/copyright`       | `9e3a4384b6d8d2358d44103f62bcd948328b3f8a63a1a6baa66abeb43302d581` |
| `libcrypt1` 1:4.4.18-4                | `/usr/share/doc/libcrypt1/copyright`         | `5b0071d92fec4640942cea6af421f561698dbde02c9c4c62d563fb254c34f644` |
| `libdb5.3` 5.3.28+dfsg1-0.8           | `/usr/share/doc/libdb5.3/copyright`          | `b3bbc6fbb3f2a0e6a487e953eb8c3cc4bdb6f4150f7f51d20b1e9a3c8ef92d3d` |
| `libdebconfclient0` 0.260             | `/usr/share/doc/libdebconfclient0/copyright` | `1f48252e8bd71085c67fe1f5468c67da1d2d7cc34cd8a7e9d90b9ad2df080e8e` |
| `libfontconfig1` 2.13.1-4.2           | `/usr/share/doc/libfontconfig1/copyright`    | `b215a61cdd3e62b5b17cc28b1852c78acb3dd38be0fb30706f7efc050dba91db` |
| `libicu67` 67.1-7                     | `/usr/share/doc/libicu67/copyright`          | `2f37c170c85e763bd01220ea475b1d63992a2d0a625689721658cf0cfdc3b866` |
| `libldap-2.4-2` 2.4.57+dfsg-3+deb11u1 | `/usr/share/doc/libldap-2.4-2/copyright`     | `0690f1ee382f98e95b446743db55395641d5e258de65939e9cb1c660d67a43a8` |
| `libpcre2-8-0` 10.36-2+deb11u1        | `/usr/share/doc/libpcre2-8-0/copyright`      | `f65dae37239e4d61a1bdeaf2ded76b8569d012a054aa042233b78615e7a83210` |
| `libpcre3` 2:8.39-13                  | `/usr/share/doc/libpcre3/copyright`          | `ac9276490d2fa167442ae1aae33926514ad10c8886baa40046c5e367fccc5938` |
| `libss2` 1.46.2-2                     | `/usr/share/doc/libss2/copyright`            | `6f717a1464301a641ac17e7301f1a1b221da802e8edf8cf4bc963721d487b146` |
| `libssl1.1` 1.1.1w-0+deb11u1          | `/usr/share/doc/libssl1.1/copyright`         | `bd7fb9ce3586c01003ff505d69fade885b68b0f8a1cdd7ce43630f8ed3dc119a` |
| `libsz2` 1.0.4-1                      | `/usr/share/doc/libsz2/copyright`            | `d4db5de948df5daca9cffd24de298cda96616b0b9c66a967d0b20be664f0ebda` |
| `libxslt1.1` 1.1.34-4+deb11u1         | `/usr/share/doc/libxslt1.1/copyright`        | `4b82c8dd6e55001a5921bea1d6db20be5c51e5976d892e870324026c23f37b6f` |
| `openssl` 1.1.1w-0+deb11u1            | `/usr/share/doc/openssl/copyright`           | `bd7fb9ce3586c01003ff505d69fade885b68b0f8a1cdd7ce43630f8ed3dc119a` |
| `tzdata` 2024a-0+deb11u1              | `/usr/share/doc/tzdata/copyright`            | `75b41b8de75b1596a239f6fa8e4caa409de4cf985cee2943d2a94b4e96a5197d` |

The database image's `libdb5.3` copyright file contains Berkeley DB redistribution terms
requiring source-code availability information in the circumstances described there;
review that condition before redistributing this image. `libssl1.1` and `openssl` state
that both the OpenSSL and original SSLeay terms apply. `libldap-2.4-2` and `libicu67`
contain multiple licence notices; use the complete files rather than a single summary label.

The scanner also identified three Go modules. `gosu --version` in the image reports 1.17;
the [upstream 1.17 licence](https://github.com/tianon/gosu/blob/1.17/LICENSE) is Apache-2.0.
The module [`github.com/moby/sys/user` v0.1.0](https://github.com/moby/sys/blob/user/v0.1.0/LICENSE)
is Apache-2.0 and [`golang.org/x/sys` v0.13.0](https://github.com/golang/sys/blob/v0.13.0/LICENSE)
is BSD-3-Clause. These upstream references do not establish that all Go licence notices
are present in the image; check the binary distribution and applicable notices.

### citydb-tool image: unrecognised Debian entries

Each listed file is present in the scanned citydb-tool image. As with the database image,
read the complete copyright file for the applicable notices and terms.

| Component                             | Evidence in image                            | SHA-256 of copyright file                                          |
| ------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------ |
| `fontconfig` 2.15.0-1.1ubuntu2        | `/usr/share/doc/fontconfig/copyright`        | `b215a61cdd3e62b5b17cc28b1852c78acb3dd38be0fb30706f7efc050dba91db` |
| `fontconfig-config` 2.15.0-1.1ubuntu2 | `/usr/share/doc/fontconfig-config/copyright` | `b215a61cdd3e62b5b17cc28b1852c78acb3dd38be0fb30706f7efc050dba91db` |
| `libcrypt1` 1:4.4.36-4build1          | `/usr/share/doc/libcrypt1/copyright`         | `5a5e7ca0e9f3f9679977e3a3e9ede45ad92885a3297ea78e766979f9866c5a16` |
| `libfontconfig1` 2.15.0-1.1ubuntu2    | `/usr/share/doc/libfontconfig1/copyright`    | `b215a61cdd3e62b5b17cc28b1852c78acb3dd38be0fb30706f7efc050dba91db` |

### citydb-tool image: Java entries

For the 85 Java entries the scanner reported without licence metadata, the table identifies
evidence found in the distributed JAR, exact-version Maven metadata or an explicitly
labelled parent POM. An embedded licence file is recorded as such; it must be read with
any accompanying notices and licences for shaded components. Parent POM evidence can
indicate inherited project metadata but is not proof of the terms of every embedded file.
`Not established` remains an open item. `about.html` in the three EMF JARs declares
EPL-2.0 subject to its stated conditions.

| Component                                   | Evidence                                                                                                                                                                                                                                                  | Source                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GeographicLib-Java@1.49`                   | The MIT License(MIT) (exact POM)                                                                                                                                                                                                                          | [exact POM](https://repo.maven.apache.org/maven2/net/sf/geographiclib/GeographicLib-Java/1.49/GeographicLib-Java-1.49.pom)                                                                                                                                                                                |
| `Saxon-HE@13.1`                             | Mozilla Public License Version 2.0 (exact POM)                                                                                                                                                                                                            | [exact POM](https://repo.maven.apache.org/maven2/net/sf/saxon/Saxon-HE/13.1/Saxon-HE-13.1.pom)                                                                                                                                                                                                            |
| `apiguardian-api@1.1.2`                     | The Apache License, Version 2.0 (exact POM); licence text in JAR                                                                                                                                                                                          | [exact POM](https://repo.maven.apache.org/maven2/org/apiguardian/apiguardian-api/1.1.2/apiguardian-api-1.1.2.pom); `/opt/citydb-tool/lib/apiguardian-api-1.1.2.jar:META-INF/LICENSE`                                                                                                                      |
| `checker-qual@3.55.1`                       | The MIT License (exact POM); Bundle-License: MIT; licence text in JAR                                                                                                                                                                                     | [exact POM](https://repo.maven.apache.org/maven2/org/checkerframework/checker-qual/3.55.1/checker-qual-3.55.1.pom); `/opt/citydb-tool/lib/checker-qual-3.55.1.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/checker-qual-3.55.1.jar:META-INF/LICENSE.txt`                                              |
| `citydb-cli@1.4.1`                          | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/citydb-cli-1.4.1.jar:META-INF/LICENSE.txt`                                                                                                                                                                                                                                          |
| `citydb-config@1.4.1`                       | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/citydb-config-1.4.1.jar:META-INF/LICENSE.txt`                                                                                                                                                                                                                                       |
| `citydb-core@1.4.1`                         | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/citydb-core-1.4.1.jar:META-INF/LICENSE.txt`                                                                                                                                                                                                                                         |
| `citydb-database@1.4.1`                     | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/citydb-database-1.4.1.jar:META-INF/LICENSE.txt`                                                                                                                                                                                                                                     |
| `citydb-database-postgres@1.4.1`            | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/citydb-database-postgres-1.4.1.jar:META-INF/LICENSE.txt`                                                                                                                                                                                                                            |
| `citydb-io@1.4.1`                           | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/citydb-io-1.4.1.jar:META-INF/LICENSE.txt`                                                                                                                                                                                                                                           |
| `citydb-io-citygml@1.4.1`                   | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/citydb-io-citygml-1.4.1.jar:META-INF/LICENSE.txt`                                                                                                                                                                                                                                   |
| `citydb-model@1.4.1`                        | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/citydb-model-1.4.1.jar:META-INF/LICENSE.txt`                                                                                                                                                                                                                                        |
| `citydb-operation@1.4.1`                    | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/citydb-operation-1.4.1.jar:META-INF/LICENSE.txt`                                                                                                                                                                                                                                    |
| `citydb-plugin@1.4.1`                       | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/citydb-plugin-1.4.1.jar:META-INF/LICENSE.txt`                                                                                                                                                                                                                                       |
| `citydb-query@1.4.1`                        | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/citydb-query-1.4.1.jar:META-INF/LICENSE.txt`                                                                                                                                                                                                                                        |
| `citydb-util@1.4.1`                         | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/citydb-util-1.4.1.jar:META-INF/LICENSE.txt`                                                                                                                                                                                                                                         |
| `citygml4j-cityjson@3.5.2`                  | The Apache License, Version 2.0 (exact POM); licence text in JAR                                                                                                                                                                                          | [exact POM](https://repo.maven.apache.org/maven2/org/citygml4j/citygml4j-cityjson/3.5.2/citygml4j-cityjson-3.5.2.pom); `/opt/citydb-tool/lib/citygml4j-cityjson-3.5.2.jar:META-INF/LICENSE`                                                                                                               |
| `citygml4j-core@3.5.2`                      | The Apache License, Version 2.0 (exact POM); licence text in JAR                                                                                                                                                                                          | [exact POM](https://repo.maven.apache.org/maven2/org/citygml4j/citygml4j-core/3.5.2/citygml4j-core-3.5.2.pom); `/opt/citydb-tool/lib/citygml4j-core-3.5.2.jar:META-INF/LICENSE`                                                                                                                           |
| `citygml4j-xml@3.5.2`                       | The Apache License, Version 2.0 (exact POM); licence text in JAR                                                                                                                                                                                          | [exact POM](https://repo.maven.apache.org/maven2/org/citygml4j/citygml4j-xml/3.5.2/citygml4j-xml-3.5.2.pom); `/opt/citydb-tool/lib/citygml4j-xml-3.5.2.jar:META-INF/LICENSE`                                                                                                                              |
| `classindex@3.13.1`                         | Apache-2.0; exact Maven JAR and image JAR have the same SHA-256                                                                                                                                                                                           | [exact POM](https://repo.maven.apache.org/maven2/org/xmlobjects/classindex/3.13.1/classindex-3.13.1.pom); `/opt/citydb-tool/lib/classindex-3.13.1.jar`                                                                                                                                                    |
| `commonmark@0.30.0`                         | BSD-2-Clause (exact POM); Bundle-License: https://opensource.org/licenses/BSD-2-Clause; licence text in JAR                                                                                                                                               | [exact POM](https://repo.maven.apache.org/maven2/org/commonmark/commonmark/0.30.0/commonmark-0.30.0.pom); `/opt/citydb-tool/lib/commonmark-0.30.0.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/commonmark-0.30.0.jar:META-INF/LICENSE.txt`                                                            |
| `commonmark-ext-gfm-strikethrough@0.30.0`   | BSD-2-Clause (parent POM); Bundle-License: https://opensource.org/licenses/BSD-2-Clause; licence text in JAR                                                                                                                                              | [parent POM](https://repo.maven.apache.org/maven2/org/commonmark/commonmark-parent/0.30.0/commonmark-parent-0.30.0.pom); `/opt/citydb-tool/lib/commonmark-ext-gfm-strikethrough-0.30.0.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/commonmark-ext-gfm-strikethrough-0.30.0.jar:META-INF/LICENSE.txt` |
| `commonmark-ext-gfm-tables@0.30.0`          | BSD-2-Clause (parent POM); Bundle-License: https://opensource.org/licenses/BSD-2-Clause; licence text in JAR                                                                                                                                              | [parent POM](https://repo.maven.apache.org/maven2/org/commonmark/commonmark-parent/0.30.0/commonmark-parent-0.30.0.pom); `/opt/citydb-tool/lib/commonmark-ext-gfm-tables-0.30.0.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/commonmark-ext-gfm-tables-0.30.0.jar:META-INF/LICENSE.txt`               |
| `commons-codec@1.19.0`                      | Apache-2.0 (parent POM); Bundle-License: https://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                                             | [parent POM](https://repo.maven.apache.org/maven2/org/apache/apache/35/apache-35.pom); `/opt/citydb-tool/lib/commons-codec-1.19.0.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/commons-codec-1.19.0.jar:META-INF/LICENSE.txt`                                                                         |
| `commons-compress@1.28.0`                   | Apache-2.0 (parent POM); Bundle-License: https://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                                             | [parent POM](https://repo.maven.apache.org/maven2/org/apache/apache/35/apache-35.pom); `/opt/citydb-tool/lib/commons-compress-1.28.0.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/commons-compress-1.28.0.jar:META-INF/LICENSE.txt`                                                                   |
| `commons-csv@1.14.1`                        | Apache-2.0 (parent POM); Bundle-License: https://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                                             | [parent POM](https://repo.maven.apache.org/maven2/org/apache/apache/35/apache-35.pom); `/opt/citydb-tool/lib/commons-csv-1.14.1.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/commons-csv-1.14.1.jar:META-INF/LICENSE.txt`                                                                             |
| `commons-io@2.22.0`                         | Apache-2.0 (parent POM); Bundle-License: https://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                                             | [parent POM](https://repo.maven.apache.org/maven2/org/apache/apache/37/apache-37.pom); `/opt/citydb-tool/lib/commons-io-2.22.0.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/commons-io-2.22.0.jar:META-INF/LICENSE.txt`                                                                               |
| `commons-lang3@3.18.0`                      | Apache-2.0 (parent POM); Bundle-License: https://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                                             | [parent POM](https://repo.maven.apache.org/maven2/org/apache/apache/35/apache-35.pom); `/opt/citydb-tool/lib/commons-lang3-3.18.0.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/commons-lang3-3.18.0.jar:META-INF/LICENSE.txt`                                                                         |
| `commons-pool@1.5.4`                        | The Apache Software License, Version 2.0 (parent POM); Bundle-License: http://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                | [parent POM](https://repo.maven.apache.org/maven2/org/apache/apache/4/apache-4.pom); `/opt/citydb-tool/lib/commons-pool-1.5.4-module.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/commons-pool-1.5.4-module.jar:META-INF/LICENSE.txt`                                                                 |
| `ejml-core@0.41-module`                     | The Apache License, Version 2.0 (exact POM)                                                                                                                                                                                                               | [exact POM](https://repo.maven.apache.org/maven2/org/ejml/ejml-core/0.41/ejml-core-0.41.pom)                                                                                                                                                                                                              |
| `ejml-ddense@0.41-module`                   | The Apache License, Version 2.0 (exact POM)                                                                                                                                                                                                               | [exact POM](https://repo.maven.apache.org/maven2/org/ejml/ejml-ddense/0.41/ejml-ddense-0.41.pom)                                                                                                                                                                                                          |
| `fastjson2@2.0.66`                          | Apache 2 (exact POM)                                                                                                                                                                                                                                      | [exact POM](https://repo.maven.apache.org/maven2/com/alibaba/fastjson2/fastjson2/2.0.66/fastjson2-2.0.66.pom)                                                                                                                                                                                             |
| `gml-objects@2.1.0`                         | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/gml-objects-2.1.0.jar:META-INF/LICENSE`                                                                                                                                                                                                                                             |
| `gt-api@35.2`                               | Lesser General Public License (LGPL) (exact POM)                                                                                                                                                                                                          | [exact POM](https://repo.osgeo.org/repository/release/org/geotools/gt-api/35.2/gt-api-35.2.pom)                                                                                                                                                                                                           |
| `gt-epsg-extension@35.2`                    | Lesser General Public License (LGPL) (exact POM)                                                                                                                                                                                                          | [exact POM](https://repo.osgeo.org/repository/release/org/geotools/gt-epsg-extension/35.2/gt-epsg-extension-35.2.pom)                                                                                                                                                                                     |
| `gt-epsg-wkt@35.2`                          | Lesser General Public License (LGPL) (exact POM)                                                                                                                                                                                                          | [exact POM](https://repo.osgeo.org/repository/release/org/geotools/gt-epsg-wkt/35.2/gt-epsg-wkt-35.2.pom)                                                                                                                                                                                                 |
| `gt-metadata@35.2`                          | Lesser General Public License (LGPL) (exact POM)                                                                                                                                                                                                          | [exact POM](https://repo.osgeo.org/repository/release/org/geotools/gt-metadata/35.2/gt-metadata-35.2.pom)                                                                                                                                                                                                 |
| `gt-referencing@35.2`                       | Lesser General Public License (LGPL) (exact POM)                                                                                                                                                                                                          | [exact POM](https://repo.osgeo.org/repository/release/org/geotools/gt-referencing/35.2/gt-referencing-35.2.pom)                                                                                                                                                                                           |
| `h2-mvstore@2.5.252`                        | Bundle-License: https://h2database.com/html/license.html                                                                                                                                                                                                  | `/opt/citydb-tool/lib/h2-mvstore-2.5.252.jar:META-INF/MANIFEST.MF`                                                                                                                                                                                                                                        |
| `imagen-core@0.9.3`                         | The Apache Software License, Version 2.0 (parent POM)                                                                                                                                                                                                     | [parent POM](https://repo.maven.apache.org/maven2/org/eclipse/imagen/imagen/0.9.3/imagen-0.9.3.pom)                                                                                                                                                                                                       |
| `indriya@2.2`                               | BSD 3-Clause (exact POM)                                                                                                                                                                                                                                  | [exact POM](https://repo.maven.apache.org/maven2/tech/units/indriya/2.2/indriya-2.2.pom)                                                                                                                                                                                                                  |
| `isorelax@20090621`                         | MIT for ISO RELAX. The embedded Oracle Maven POM has separate CDDL 1.1 or GPL 2.0 with Classpath exception terms. See the notices below.                                                                                                                  | [exact source JAR](https://repo.maven.apache.org/maven2/com/sun/xml/bind/jaxb/isorelax/20090621/isorelax-20090621-sources.jar); `/opt/citydb-tool/lib/woodstox-core-7.3.0.jar`                                                                                                                            |
| `jackson-annotations@2.22`                  | The Apache Software License, Version 2.0 (exact POM); Bundle-License: https://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                | [exact POM](https://repo.maven.apache.org/maven2/com/fasterxml/jackson/core/jackson-annotations/2.22/jackson-annotations-2.22.pom); `/opt/citydb-tool/lib/jackson-annotations-2.22.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/jackson-annotations-2.22.jar:META-INF/LICENSE`                        |
| `jackson-core@2.22.3`                       | The Apache Software License, Version 2.0 (exact POM); Bundle-License: https://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                | [exact POM](https://repo.maven.apache.org/maven2/com/fasterxml/jackson/core/jackson-core/2.22.3/jackson-core-2.22.3.pom); `/opt/citydb-tool/lib/jackson-core-2.22.3.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/jackson-core-2.22.3.jar:META-INF/LICENSE`                                            |
| `jackson-core@3.2.4`                        | The Apache Software License, Version 2.0 (exact POM); Bundle-License: https://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                | [exact POM](https://repo.maven.apache.org/maven2/tools/jackson/core/jackson-core/3.2.4/jackson-core-3.2.4.pom); `/opt/citydb-tool/lib/jackson-core-3.2.4.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/jackson-core-3.2.4.jar:META-INF/LICENSE`                                                        |
| `jackson-databind@2.22.3`                   | The Apache Software License, Version 2.0 (exact POM); Bundle-License: https://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                | [exact POM](https://repo.maven.apache.org/maven2/com/fasterxml/jackson/core/jackson-databind/2.22.3/jackson-databind-2.22.3.pom); `/opt/citydb-tool/lib/jackson-databind-2.22.3.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/jackson-databind-2.22.3.jar:META-INF/LICENSE`                            |
| `jackson-databind@3.2.4`                    | The Apache Software License, Version 2.0 (exact POM); Bundle-License: https://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                | [exact POM](https://repo.maven.apache.org/maven2/tools/jackson/core/jackson-databind/3.2.4/jackson-databind-3.2.4.pom); `/opt/citydb-tool/lib/jackson-databind-3.2.4.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/jackson-databind-3.2.4.jar:META-INF/LICENSE`                                        |
| `jakarta.annotation-api@1.3.4`              | EPL 2.0 (exact POM); GPL2 w/ CPE (exact POM); Bundle-License: http://www.eclipse.org/legal/epl-2.0, https://www.gnu.org/software/classpath/license.html                                                                                                   | [exact POM](https://repo.maven.apache.org/maven2/jakarta/annotation/jakarta.annotation-api/1.3.4/jakarta.annotation-api-1.3.4.pom); `/opt/citydb-tool/lib/jakarta.annotation-api-1.3.4.jar:META-INF/MANIFEST.MF`                                                                                          |
| `jakarta.inject-api@2.0.1`                  | The Apache Software License, Version 2.0 (exact POM); Bundle-License: http://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                 | [exact POM](https://repo.maven.apache.org/maven2/jakarta/inject/jakarta.inject-api/2.0.1/jakarta.inject-api-2.0.1.pom); `/opt/citydb-tool/lib/jakarta.inject-api-2.0.1.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/jakarta.inject-api-2.0.1.jar:META-INF/LICENSE.txt`                                |
| `jgridshift-core@1.3`                       | LGPL grant without a version in the four verified source files. LGPL 2.1 is included upstream and its section 13 permits choosing it. All four class files were reproduced byte for byte.                                                                 | [historical 1.3 source](https://github.com/geosolutions-it/jgridshift/tree/dc0cc5768341a0f4c125cb6a0c5f0ac4a0ea1e15); `/opt/citydb-tool/lib/jgridshift-core-1.3-module.jar`                                                                                                                               |
| `jrt-fs@25.0.4.1`                           | GPL-2.0-only with Classpath exception in all 31 matching top-level source headers; compiled correspondence and other resources not independently checked                                                                                                  | [source tree at image commit](https://github.com/adoptium/jdk25u/tree/520406d87195/src/java.base/share/classes/jdk/internal); `/opt/java/openjdk/legal/java.base/LICENSE`                                                                                                                                 |
| `jts-core@1.20.0`                           | Eclipse Public License, Version 2.0 (parent POM); Eclipse Distribution License - v 1.0 (parent POM); Bundle-License: https://github.com/locationtech/jts/blob/master/LICENSE_EPLv2.txt, https://github.com/locationtech/jts/blob/master/LICENSE_EDLv1.txt | [parent POM](https://repo.maven.apache.org/maven2/org/locationtech/jts/jts/1.20.0/jts-1.20.0.pom); `/opt/citydb-tool/lib/jts-core-1.20.0.jar:META-INF/MANIFEST.MF`                                                                                                                                        |
| `log4j-api@2.26.1`                          | Apache-2.0 (exact POM); Bundle-License: "Apache-2.0";link="https://www.apache.org/licenses/LICENSE-2.0.txt"; licence text in JAR                                                                                                                          | [exact POM](https://repo.maven.apache.org/maven2/org/apache/logging/log4j/log4j-api/2.26.1/log4j-api-2.26.1.pom); `/opt/citydb-tool/lib/log4j-api-2.26.1.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/log4j-api-2.26.1.jar:META-INF/LICENSE`                                                          |
| `log4j-core@2.26.1`                         | Apache-2.0 (exact POM); Bundle-License: "Apache-2.0";link="https://www.apache.org/licenses/LICENSE-2.0.txt"; licence text in JAR                                                                                                                          | [exact POM](https://repo.maven.apache.org/maven2/org/apache/logging/log4j/log4j-core/2.26.1/log4j-core-2.26.1.pom); `/opt/citydb-tool/lib/log4j-core-2.26.1.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/log4j-core-2.26.1.jar:META-INF/LICENSE`                                                      |
| `log4j-jul@2.26.1`                          | Apache-2.0 (exact POM); Bundle-License: "Apache-2.0";link="https://www.apache.org/licenses/LICENSE-2.0.txt"; licence text in JAR                                                                                                                          | [exact POM](https://repo.maven.apache.org/maven2/org/apache/logging/log4j/log4j-jul/2.26.1/log4j-jul-2.26.1.pom); `/opt/citydb-tool/lib/log4j-jul-2.26.1.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/log4j-jul-2.26.1.jar:META-INF/LICENSE`                                                          |
| `log4j-slf4j2-impl@2.26.1`                  | Apache-2.0 (exact POM); Bundle-License: "Apache-2.0";link="https://www.apache.org/licenses/LICENSE-2.0.txt"; licence text in JAR                                                                                                                          | [exact POM](https://repo.maven.apache.org/maven2/org/apache/logging/log4j/log4j-slf4j2-impl/2.26.1/log4j-slf4j2-impl-2.26.1.pom); `/opt/citydb-tool/lib/log4j-slf4j2-impl-2.26.1.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/log4j-slf4j2-impl-2.26.1.jar:META-INF/LICENSE`                          |
| `net.opengis.ows@35.2`                      | Lesser General Public License (LGPL) (parent POM)                                                                                                                                                                                                         | [parent POM](https://repo.osgeo.org/repository/release/org/geotools/modules/35.2/modules-35.2.pom)                                                                                                                                                                                                        |
| `object-copier@1.2.0`                       | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/object-copier-1.2.0.jar:META-INF/LICENSE`                                                                                                                                                                                                                                           |
| `org.eclipse.emf.common@2.15.0-SNAPSHOT`    | EPL-2.0 in plugin about.html                                                                                                                                                                                                                              | `/opt/citydb-tool/lib/org.eclipse.emf.common-2.15.0.jar:about.html`                                                                                                                                                                                                                                       |
| `org.eclipse.emf.ecore@2.15.0-SNAPSHOT`     | EPL-2.0 in plugin about.html                                                                                                                                                                                                                              | `/opt/citydb-tool/lib/org.eclipse.emf.ecore-2.15.0.jar:about.html`                                                                                                                                                                                                                                        |
| `org.eclipse.emf.ecore.xmi@2.15.0-SNAPSHOT` | EPL-2.0 in plugin about.html                                                                                                                                                                                                                              | `/opt/citydb-tool/lib/org.eclipse.emf.ecore.xmi-2.15.0.jar:about.html`                                                                                                                                                                                                                                    |
| `org.w3.xlink@35.2`                         | Lesser General Public License (LGPL) (parent POM)                                                                                                                                                                                                         | [parent POM](https://repo.osgeo.org/repository/release/org/geotools/modules/35.2/modules-35.2.pom)                                                                                                                                                                                                        |
| `picocli@4.7.7`                             | The Apache Software License, version 2.0 (exact POM)                                                                                                                                                                                                      | [exact POM](https://repo.maven.apache.org/maven2/info/picocli/picocli/4.7.7/picocli-4.7.7.pom)                                                                                                                                                                                                            |
| `postgresql@42.7.14`                        | BSD-2-Clause (exact POM); Bundle-License: BSD-2-Clause; licence text in JAR                                                                                                                                                                               | [exact POM](https://repo.maven.apache.org/maven2/org/postgresql/postgresql/42.7.14/postgresql-42.7.14.pom); `/opt/citydb-tool/lib/postgresql-42.7.14.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/postgresql-42.7.14.jar:META-INF/LICENSE`                                                            |
| `relaxng-datatype@4.0.9`                    | Eclipse Distribution License - v 1.0 (parent POM); Bundle-License: http://www.eclipse.org/org/documents/edl-v10.php                                                                                                                                       | [parent POM](https://repo.maven.apache.org/maven2/org/glassfish/jaxb/jaxb-external-parent/4.0.9/jaxb-external-parent-4.0.9.pom); `/opt/citydb-tool/lib/relaxng-datatype-4.0.9.jar:META-INF/MANIFEST.MF`                                                                                                   |
| `si-quantity@2.1`                           | BSD 3-Clause (parent POM); Bundle-License: https://opensource.org/licenses/BSD-3-Clause                                                                                                                                                                   | [parent POM](https://repo.maven.apache.org/maven2/tech/uom/uom-parent/2.1.2/uom-parent-2.1.2.pom); `/opt/citydb-tool/lib/si-quantity-2.1.jar:META-INF/MANIFEST.MF`                                                                                                                                        |
| `si-units@2.1`                              | BSD 3-Clause (parent POM); Bundle-License: "BSD 3-Clause";link="https://opensource.org/licenses/BSD-3-Clause"                                                                                                                                             | [parent POM](https://repo.maven.apache.org/maven2/tech/uom/uom-parent/2.1.2/uom-parent-2.1.2.pom); `/opt/citydb-tool/lib/si-units-2.1.jar:META-INF/MANIFEST.MF`                                                                                                                                           |
| `slf4j-api@2.0.20`                          | MIT (parent POM); Bundle-License: https://opensource.org/license/mit; licence text in JAR                                                                                                                                                                 | [parent POM](https://repo.maven.apache.org/maven2/org/slf4j/slf4j-bom/2.0.20/slf4j-bom-2.0.20.pom); `/opt/citydb-tool/lib/slf4j-api-2.0.20.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/slf4j-api-2.0.20.jar:META-INF/LICENSE.txt`                                                                    |
| `sqlbuilder@3.2.1`                          | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/sqlbuilder-3.2.1.jar:META-INF/LICENSE`                                                                                                                                                                                                                                              |
| `stax2-api@4.3.1`                           | The BSD 2-Clause License (exact POM); Bundle-License: http://www.opensource.org/licenses/bsd-license.php; licence text in JAR                                                                                                                             | [exact POM](https://repo.maven.apache.org/maven2/org/codehaus/woodstox/stax2-api/4.3.1/stax2-api-4.3.1.pom); `/opt/citydb-tool/lib/stax2-api-4.3.1.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/stax2-api-4.3.1.jar:META-INF/LICENSE`                                                                 |
| `systems-common@2.1`                        | BSD (parent POM)                                                                                                                                                                                                                                          | [parent POM](https://repo.maven.apache.org/maven2/systems/uom/systems-parent/2.1/systems-parent-2.1.pom)                                                                                                                                                                                                  |
| `systems-quantity@2.1`                      | BSD (parent POM); Bundle-License: BSD 3-Clause                                                                                                                                                                                                            | [parent POM](https://repo.maven.apache.org/maven2/systems/uom/systems-parent/2.1/systems-parent-2.1.pom); `/opt/citydb-tool/lib/systems-quantity-2.1.jar:META-INF/MANIFEST.MF`                                                                                                                            |
| `tika-core@4.1.0`                           | Apache-2.0 (parent POM); Bundle-License: https://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                                             | [parent POM](https://repo.maven.apache.org/maven2/org/apache/apache/40/apache-40.pom); `/opt/citydb-tool/lib/tika-core-4.1.0.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/tika-core-4.1.0.jar:META-INF/LICENSE`                                                                                       |
| `tika-serialization@4.1.0`                  | Apache-2.0 (parent POM); licence text in JAR                                                                                                                                                                                                              | [parent POM](https://repo.maven.apache.org/maven2/org/apache/apache/40/apache-40.pom); `/opt/citydb-tool/lib/tika-serialization-4.1.0.jar:META-INF/LICENSE`                                                                                                                                               |
| `tomcat-jdbc@11.0.27-module`                | Apache License, Version 2.0 (exact POM); licence text in JAR                                                                                                                                                                                              | [exact POM](https://repo.maven.apache.org/maven2/org/apache/tomcat/tomcat-jdbc/11.0.27/tomcat-jdbc-11.0.27.pom); `/opt/citydb-tool/lib/tomcat-jdbc-11.0.27-module.jar:LICENSE`                                                                                                                            |
| `tomcat-juli@11.0.27`                       | Apache License, Version 2.0 (exact POM); Bundle-License: https://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                             | [exact POM](https://repo.maven.apache.org/maven2/org/apache/tomcat/tomcat-juli/11.0.27/tomcat-juli-11.0.27.pom); `/opt/citydb-tool/lib/tomcat-juli-11.0.27.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/tomcat-juli-11.0.27.jar:META-INF/LICENSE`                                                     |
| `unit-api@2.2`                              | BSD 3-Clause (Maven POM)                                                                                                                                                                                                                                  | [exact POM](https://repo.maven.apache.org/maven2/javax/measure/unit-api/2.2/unit-api-2.2.pom)                                                                                                                                                                                                             |
| `uom-lib-common@2.2`                        | BSD (exact POM)                                                                                                                                                                                                                                           | [exact POM](https://repo.maven.apache.org/maven2/tech/uom/lib/uom-lib-common/2.2/uom-lib-common-2.2.pom)                                                                                                                                                                                                  |
| `woodstox-core@7.3.0`                       | The Apache License, Version 2.0 (exact POM); Bundle-License: http://www.apache.org/licenses/LICENSE-2.0.txt; licence text in JAR                                                                                                                          | [exact POM](https://repo.maven.apache.org/maven2/com/fasterxml/woodstox/woodstox-core/7.3.0/woodstox-core-7.3.0.pom); `/opt/citydb-tool/lib/woodstox-core-7.3.0.jar:META-INF/MANIFEST.MF`; `/opt/citydb-tool/lib/woodstox-core-7.3.0.jar:META-INF/LICENSE`                                                |
| `xal-objects@2.1.0`                         | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/xal-objects-2.1.0.jar:META-INF/LICENSE`                                                                                                                                                                                                                                             |
| `xml-objects@2.0.2`                         | licence text in JAR                                                                                                                                                                                                                                       | `/opt/citydb-tool/lib/xml-objects-2.0.2.jar:META-INF/LICENSE`                                                                                                                                                                                                                                             |
| `xmlresolver@6.1.0`                         | Apache License version 2.0 (exact POM)                                                                                                                                                                                                                    | [exact POM](https://repo.maven.apache.org/maven2/org/xmlresolver/xmlresolver/6.1.0/xmlresolver-6.1.0.pom)                                                                                                                                                                                                 |
| `xmlresolver@6.1.0-data`                    | Apache License version 2.0 (exact POM)                                                                                                                                                                                                                    | [exact POM](https://repo.maven.apache.org/maven2/org/xmlresolver/xmlresolver/6.1.0/xmlresolver-6.1.0.pom)                                                                                                                                                                                                 |
| `xsdlib@2022.7`                             | BSD (exact POM)                                                                                                                                                                                                                                           | [exact POM](https://repo.maven.apache.org/maven2/net/java/dev/msv/xsdlib/2022.7/xsdlib-2022.7.pom)                                                                                                                                                                                                        |
| `xsom@4.0.9`                                | Eclipse Distribution License - v 1.0 (exact POM); Bundle-License: http://www.eclipse.org/org/documents/edl-v10.php                                                                                                                                        | [exact POM](https://repo.maven.apache.org/maven2/org/glassfish/jaxb/xsom/4.0.9/xsom-4.0.9.pom); `/opt/citydb-tool/lib/xsom-4.0.9.jar:META-INF/MANIFEST.MF`                                                                                                                                                |

Further checks on the scanned image on 2026-12-08:

- `classindex-3.13.1.jar` has SHA-256
  `3d5660d158f60862f5cb16915df72d503c3e56d4ba522d64b2aa4c810ab2a5b9`, identical to
  [Maven Central's org.xmlobjects artifact](https://repo.maven.apache.org/maven2/org/xmlobjects/classindex/3.13.1/classindex-3.13.1.jar).
  Its exact POM declares Apache-2.0. This supersedes the earlier uncertainty about the
  forked artifact. The scanner's inferred group `classindex` was incorrect.
- The image's jGridShift 1.3 module JAR and the [OSGeo JAR](https://repo.osgeo.org/repository/release/it/geosolutions/jgridshift/jgridshift-core/1.3/jgridshift-core-1.3.jar)
  contain the same seven files; only `META-INF/MANIFEST.MF` differs in content. The
  [2020-03-29 source revision](https://github.com/geosolutions-it/jgridshift/tree/dc0cc5768341a0f4c125cb6a0c5f0ac4a0ea1e15)
  has root and core POMs identical to the corresponding OSGeo POMs. With the compiler
  version named by the OSGeo manifest ([OpenJDK 8u242](https://github.com/AdoptOpenJDK/openjdk8-binaries/releases/tag/jdk8u242-b08)),
  `javac -encoding UTF-8 -source 6 -target 6 -g` on `core/src/main/java` reproduces all
  four class files byte for byte in both JARs. The OSGeo and image JAR SHA-256 values are
  `303eb6a6f6f87369f6b9e3dcacefd6f9b0ad55920cd65a7f162ab9a23401c722` and
  `9453b0ae2aeab54b6cb0f89a39b73fda6dc4784d64be70d4f8eda4036cb95860`, respectively.
  Each of the four source files carries the 2003 Objectix Pty Ltd copyright and grants
  use under the LGPL without specifying a version. The revision includes the full
  [LGPL 2.1 text](https://github.com/geosolutions-it/jgridshift/blob/dc0cc5768341a0f4c125cb6a0c5f0ac4a0ea1e15/lgpl.txt).
  Its section 13 permits choosing an FSF-published version for an unversioned grant, so
  LGPL 2.1 is an available choice for this copy. Record the grant as unversioned LGPL.
  A distribution that includes the JAR should retain the Objectix notices and the full
  LGPL text, make the verified corresponding library source and build files available, and
  meet the conditions for the way the library is combined with other components. The
  image JAR has no embedded licence file.
- The embedded Woodstox 7.3.0 POM declares `com.sun.xml.bind.jaxb:isorelax:20090621`
  and names that artifact and both package relocations in its shade configuration.
  The exact isorelax 20090621 source JAR contains 42 Java files. The shaded JAR contains 29
  distinct top-level `org_isorelax` and 13 distinct top-level `org_jp_gr_xml` class names;
  all 42 match source names under `org/iso_relax` and `jp/gr/xml/relax`, respectively. Nine
  matching source files have MIT-style notices and 33 have no licence grant in their header.
  This is a name comparison, not proof of byte-for-byte source correspondence or a grant for
  every shaded class. The [ISO RELAX project](https://sourceforge.net/projects/iso-relax/)
  identifies its licence as MIT, and a [Woodstox issue](https://github.com/FasterXML/woodstox/issues/200)
  explains why `com.sun.xml.bind.jaxb:isorelax:20090621` is shaded into Woodstox. These
  support provenance but do not themselves establish the notices for every shaded file.
  [Oracle's licensing manual](https://docs.oracle.com/cd/E69224_01/doc.302/convergence_302_licensing_information.pdf)
  separately identifies `iso-relax.jar` version 20090621 as MIT and provides the ISO RELAX
  project's copyright notice, reproduced below. It does not identify a checksum or prove
  that the shaded class bytes are identical to the particular copy Oracle distributed.
  All 51 shaded class entries, including nested classes, have corresponding names in the
  binary isorelax 20090621 JAR. A simple constant-pool relocation normalization did not make
  their class bytes identical, so this check does not prove a reproducible transformation.
  A further `javap -p -s` comparison of all 42 top-level classes, normalizing relocated
  package names, found identical declarations and descriptors, including package-private
  members. A `javap -p -s -c` comparison still differed, including instruction offsets;
  these results support the name match but do not establish binary equivalence.
  The Woodstox JAR contains one `META-INF/LICENSE`, which identifies the Jackson databind
  module, and no separate ISO RELAX licence or notice file was found inside that JAR.
  A notice for the nine source files with explicit headers is reproduced below; this does
  not close the review of the other files or of notices elsewhere in the image.
- The Temurin `/opt/java/openjdk/release` names source commit `520406d87195`. All 31
  top-level class names in `jrt-fs.jar` match Java files in the linked source tree, and all 31
  headers specify GPL version 2 only with the Classpath exception. The image includes that
  licence and exception under `/opt/java/openjdk/legal/java.base/LICENSE`. This name-based
  check does not verify binary reproducibility or independently classify non-class resources.

The image contains citydb-tool's own `/opt/citydb-tool/license/LICENSE.txt` and
`APACHE-2.0.txt`. PostgreSQL JDBC includes shaded-component licence files; the Woodstox
file situation is described above. Preserve applicable notices for each component rather
than relying only on the parent library's licence. The JAR inventory above does not by
itself establish source-availability or notice compliance for the image as a whole.

### ISO RELAX: project and source notices

These are the copyright variants and common permission notice in the nine explicitly
labelled sources matched by name in the shaded JAR. Source: the exact
[`isorelax-20090621-sources.jar`](https://repo.maven.apache.org/maven2/com/sun/xml/bind/jaxb/isorelax/20090621/isorelax-20090621-sources.jar)
(SHA-256 `099b6052151acb6a230ea7989a0166a389405ba56aae075c9518b82b7ccd65cb`).
Oracle's manual additionally lists the following project notice for `iso-relax.jar` version
20090621; it is retained along with the source-file notices:

```text
Copyright (c) 2001-2002, SourceForge ISO-RELAX Project
(ASAMI Tomoharu, Daisuke Okajima, Kohsuke Kawaguchi, and MURATA Makoto)
```

The project-level declaration strengthens the evidence for MIT but does not independently
prove the source correspondence of the 33 shaded files without headers.
For distribution of a copy governed by this MIT grant, retain the applicable copyright
and permission notices with the copy or substantial portion. The text below collects the
project notice and all distinct notices found in the nine explicitly labelled source files;
it does not establish that unrelated contents of the image share the same terms.

The two `KAWAGUCHI` name orders below appear in the sources as written. The first is used
by `AttributesDecl`, `ElementDecl`, `SchemaProvider`, `DispatcherImpl` and `IgnoredSchema`;
the second by `IslandSchema` and `IslandSchemaReader`; the two-author notice is used by
`Dispatcher` and `IslandVerifier`.

```text
Copyright 2001 Kohsuke KAWAGUCHI
Copyright 2001 KAWAGUCHI Kohsuke
Copyright 2001 MURATA Makoto, KAWAGUCHI Kohsuke

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be included
in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

### ISO RELAX: embedded Maven POM notice

Woodstox 7.3.0 contains `META-INF/maven/com.sun.xml.bind.jaxb/isorelax/pom.xml`.
Its SHA-256 is `cda6451d0231a973352b592ff950e39224ba6ba1a2f35eeab66511b5c225dff1`;
it is byte-identical to the [published 20090621 POM](https://repo.maven.apache.org/maven2/com/sun/xml/bind/jaxb/isorelax/20090621/isorelax-20090621.pom).
The following header is reproduced as published. It states terms for the contents of the
POM file; it must not be used by itself to infer the licence of every ISO RELAX class.
The header points to `packager/legal/LICENSE.txt`. The Woodstox JAR lacks that entry.
The [Oracle licence text](https://oss.oracle.com/licenses/CDDL+GPL-1.1) contains CDDL 1.1,
GPL version 2 and the Classpath exception. It matches the archived
[JAXB RI licence](https://github.com/javaee/jaxb-v2/blob/master/LICENSE) apart from a trailing
newline. The JAXB file's SHA-256 is
`1b087ad282cb3cd0a11e4e160318eab4ff0995aae7d22e6ac0d30367e196c6e3`.
JAXB RI's later source headers point directly to the Oracle URL. These sources identify
the publisher's licence text. The 2013 file at the historical path was unavailable for a
byte comparison. For a distribution containing the original POM, preserve its header and
package the full licence text at the path specified in that header alongside the MIT notices
for ISO RELAX. Apply the terms for the chosen licence option to the POM.

```text
<!--

    DO NOT ALTER OR REMOVE COPYRIGHT NOTICES OR THIS HEADER.

    Copyright (c) 2013 Oracle and/or its affiliates. All rights reserved.

    The contents of this file are subject to the terms of either the GNU
    General Public License Version 2 only ("GPL") or the Common Development
    and Distribution License("CDDL") (collectively, the "License").  You
    may not use this file except in compliance with the License.  You can
    obtain a copy of the License at
    http://glassfish.java.net/public/CDDL+GPL_1_1.html
    or packager/legal/LICENSE.txt.  See the License for the specific
    language governing permissions and limitations under the License.

    When distributing the software, include this License Header Notice in each
    file and include the License file at packager/legal/LICENSE.txt.

    GPL Classpath Exception:
    Oracle designates this particular file as subject to the "Classpath"
    exception as provided by Oracle in the GPL Version 2 section of the License
    file that accompanied this code.

    Modifications:
    If applicable, add the following below the License Header, with the fields
    enclosed by brackets [] replaced by your own identifying information:
    "Portions Copyright [year] [name of copyright owner]"

    Contributor(s):
    If you wish your version of this file to be governed by only the CDDL or
    only the GPL Version 2, indicate your decision by adding "[Contributor]
    elects to include this software in this distribution under the [CDDL or GPL
    Version 2] license."  If you don't indicate a single choice of license, a
    recipient has the option to distribute your version of this file under
    either the CDDL, the GPL Version 2 or to extend the choice of license to
    its licensees as provided above.  However, if you add GPL Version 2 code
    and therefore, elected the GPL Version 2 license, then the option applies
    only if the new code is made subject to such option by the copyright
    holder.

-->
```

### Icon provenance

The 99 `@mdi/js` imports were matched by name against the version 7.4.47 `@mdi/svg`
`meta.json` published in the [exact npm package](https://registry.npmjs.org/@mdi/svg/-/svg-7.4.47.tgz).
The archive SHA-256 is `de92e5dc9ce46c392ab5c53aa7190b19f82b40cb48872a083f788c7e13e91fef`;
the checked `apps/web/src/icons.tsx` SHA-256 is
`6a96f719d1708f72749e2c06e996e16da44d47afcc495d5663dfab3892f8fe54`.
The package metadata assigns none of the 99 to a tag containing `brand` or `logo`.
`mdiDomainSwitch`, added on 2026-12-09, was checked on its
[Pictogrammers page](https://pictogrammers.com/library/mdi/icon/domain-switch/) (author Jeff
Anders, in the library since 7.2.96, no tags) rather than in that `meta.json`.
[Pictogrammers' licence page](https://pictogrammers.com/docs/general/license/) lists
`@mdi/js` and `@mdi/svg` as Apache-2.0 and excludes its Brand / Logos category from the
Material Design Icons licence. It also says some icons may be redistributed under their
respective licences, without identifying exceptions individually. A Pictogrammers
collaborator [clarified](https://github.com/Templarian/MaterialDesign/issues/5777)
that non-brand icons are Apache-2.0 and identified brand icons as the exceptions. Based on
that clarification and the metadata and names of these 99 imports, Apache-2.0 is the
publisher-supported licence for the selected icons. The table records the published authors
and tags; it does not independently reconstruct every individual contribution. The Vite build
includes the package's licence text.

| Imported icon                   | Author in metadata | Tags in metadata                              |
| ------------------------------- | ------------------ | --------------------------------------------- |
| `mdiAlertCircleOutline`         | Google             | Alert / Error                                 |
| `mdiAlertOutline`               | Simran             | Alert / Error                                 |
| `mdiArrowAll`                   | Austin Andrews     | Arrow                                         |
| `mdiArrowDown`                  | Austin Andrews     | Arrow                                         |
| `mdiArrowUp`                    | Austin Andrews     | Arrow                                         |
| `mdiAxisZArrow`                 | Austin Andrews     | Arrow                                         |
| `mdiBench`                      | Jeff Anders        |                                               |
| `mdiBookOpenPageVariantOutline` | Google             |                                               |
| `mdiBorderBottomVariant`        | Austin Andrews     | Text / Content / Format                       |
| `mdiBorderNoneVariant`          | Austin Andrews     | Text / Content / Format                       |
| `mdiBorderVertical`             | Google             | Text / Content / Format                       |
| `mdiBridge`                     | Austin Andrews     | Places                                        |
| `mdiBullseye`                   | Simran             | Sport                                         |
| `mdiBusStop`                    | Michael Richins    | Transportation + Road, Navigation             |
| `mdiChartTimelineVariant`       | Google             | Math                                          |
| `mdiCheck`                      | Google             | Form                                          |
| `mdiChevronDown`                | Google             | Arrow                                         |
| `mdiChevronRight`               | Google             | Arrow                                         |
| `mdiCircleEditOutline`          | Google             | Edit / Modify                                 |
| `mdiCircleOpacity`              | Michael Irigoyen   | Shape, Drawing / Art                          |
| `mdiClipboardAlertOutline`      | James Coyle        | Alert / Error                                 |
| `mdiClose`                      | Google             | Math, Form                                    |
| `mdiCodeTags`                   | Google             | Developer / Languages                         |
| `mdiCompare`                    | Google             |                                               |
| `mdiCrosshairsGps`              | Google             | Navigation, Geographic Information System     |
| `mdiCubeOutline`                | Austin Andrews     | Shape, Food / Drink                           |
| `mdiCursorDefaultOutline`       | Austin Andrews     |                                               |
| `mdiCylinder`                   | Colton Wiscombe    | Shape                                         |
| `mdiDockLeft`                   | Michael Richins    |                                               |
| `mdiDockRight`                  | Michael Richins    |                                               |
| `mdiDomain`                     | Google             | Places                                        |
| `mdiDomainSwitch`               | Jeff Anders        |                                               |
| `mdiDoor`                       | Haley Halcyon      | Home Automation                               |
| `mdiDotsGrid`                   | Jeff Anders        |                                               |
| `mdiDotsHorizontal`             | Google             |                                               |
| `mdiEyeOffOutline`              | Austin Andrews     |                                               |
| `mdiEyeOutline`                 | Austin Andrews     |                                               |
| `mdiFence`                      | Michael Irigoyen   | Home Automation, Agriculture                  |
| `mdiFileDocumentOutline`        | Google             | Files / Folders                               |
| `mdiFileTreeOutline`            | Michael Irigoyen   | Files / Folders                               |
| `mdiFilterVariant`              | Google             |                                               |
| `mdiFitToPageOutline`           | Michael Irigoyen   | Text / Content / Format, Arrow                |
| `mdiFitToScreenOutline`         | Google             |                                               |
| `mdiFloorPlan`                  | james-fry          | Home Automation                               |
| `mdiFormatListBulleted`         | Google             | Text / Content / Format                       |
| `mdiFormatVerticalAlignBottom`  | Google             | Text / Content / Format                       |
| `mdiFormatVerticalAlignTop`     | Google             | Text / Content / Format                       |
| `mdiFountain`                   | Augustin Ursu      |                                               |
| `mdiGrass`                      | Google             | Nature, Agriculture                           |
| `mdiGroup`                      | Simran             |                                               |
| `mdiHelpCircleOutline`          | Google             |                                               |
| `mdiHistory`                    | Google             | Date / Time                                   |
| `mdiHomeRoof`                   | Michael Irigoyen   | Home Automation                               |
| `mdiImageOutline`               | GreenTurtwig       |                                               |
| `mdiInformationOutline`         | Google             | Settings                                      |
| `mdiKeyboardOutline`            | Google             |                                               |
| `mdiLayersOutline`              | Google             | Geographic Information System                 |
| `mdiLayersTriple`               | GreenTurtwig       |                                               |
| `mdiLinkVariant`                | Austin Andrews     |                                               |
| `mdiMagnify`                    | Google             | Geographic Information System                 |
| `mdiNavigation`                 | Google             | Navigation                                    |
| `mdiOfficeBuildingOutline`      | Joshua Solomon     | Places                                        |
| `mdiOpenInNew`                  | Google             |                                               |
| `mdiPalette`                    | Google             | Color, Drawing / Art                          |
| `mdiPencilOutline`              | Google             | Drawing / Art, Edit / Modify                  |
| `mdiPillar`                     | GreenTurtwig       |                                               |
| `mdiPineTree`                   | Austin Andrews     | Holiday, Nature, Places, Agriculture          |
| `mdiPlus`                       | Google             | Math                                          |
| `mdiPlusCircleOutline`          | Google             |                                               |
| `mdiPostLamp`                   | benjocaz45         | Home Automation                               |
| `mdiPuzzleOutline`              | Google             | Gaming / RPG                                  |
| `mdiRoadVariant`                | Austin Andrews     | Transportation + Road                         |
| `mdiRotateRight`                | Google             | Arrow                                         |
| `mdiRulerSquare`                | Michael Richins    | Hardware / Tools, Drawing / Art               |
| `mdiScissorsCutting`            | Michael Irigoyen   |                                               |
| `mdiShapeOutline`               | Google             | Shape                                         |
| `mdiSignDirection`              | Austin Andrews     |                                               |
| `mdiSofaOutline`                | Michael Irigoyen   | Home Automation                               |
| `mdiSourceBranch`               | Austin Andrews     | Developer / Languages                         |
| `mdiSourceCommit`               | Case Sandberg      |                                               |
| `mdiSquareOutline`              | Austin Andrews     | Shape                                         |
| `mdiStorefrontOutline`          | Google             | Shopping, Places                              |
| `mdiTagOutline`                 | Google             |                                               |
| `mdiTerrain`                    | Google             | Nature                                        |
| `mdiTextureBox`                 | Michael Irigoyen   | Math                                          |
| `mdiTrain`                      | Google             | Navigation, Transportation + Other            |
| `mdiTrashCanOutline`            | GreenTurtwig       |                                               |
| `mdiTrayArrowDown`              | arnoldlepineux     | Arrow                                         |
| `mdiTree`                       | Austin Andrews     | Nature, Agriculture                           |
| `mdiTuneVariant`                | Colton Wiscombe    | Audio, Settings                               |
| `mdiTunnelOutline`              | Colton Wiscombe    | Transportation + Road, Transportation + Other |
| `mdiUndoVariant`                | Austin Andrews     |                                               |
| `mdiVectorPolyline`             | Andrea Antonello   | Vector, Geographic Information System         |
| `mdiVectorUnion`                | Simran             | Vector, Geographic Information System         |
| `mdiViewGridOutline`            | Michael Richins    | View                                          |
| `mdiWall`                       | Austin Andrews     |                                               |
| `mdiWaves`                      | Michael Irigoyen   | Weather, Transportation + Water, Agriculture  |
| `mdiWeb`                        | Google             | Geographic Information System                 |
| `mdiWindowClosedVariant`        | Michael Richins    | Home Automation                               |

## Checks for each release

1. For the source release, keep the separately downloaded AdV lists and 3DCityDB images out
   of EPSq release assets. For icons, retain the publisher's clarification and repeat the
   brand/category check when imports change. Verify the provenance of the original gallery
   illustrations and preserve any additional notices required.
2. For redistribution of the upstream database or citydb-tool images, review the actual image
   digests against the inventory, including the 21 database-image and 89 citydb-tool scanner
   gaps documented above. Verify that shaded-component notices, licence files and any required
   source materials accompany the corresponding artifacts.
3. Ten locally installed packages have no top-level `LICENSE`, `LICENCE` or `COPYING` file:
   `@biomejs/cli-darwin-arm64`, `@cesium/wasm-splats`, `@rolldown/binding-darwin-arm64`,
   `bitmap-sdf`, `draco3d`, `lerc`, `mersenne-twister`, `pg-types`, `pgpass` and `pmtiles`.
   For `pg-types` and `pgpass`, full notices were recovered from their package READMEs and
   reproduced above. Check upstream notices and bundled binaries/assets for the others if
   distributing those packages. They are not among the reviewed web or server production
   modules listed above.
4. Confirm Shazarch's authority over all contributions and check any applicable agreements;
   agree how future contributions are licensed. Update this document and regenerate web and
   server notices whenever dependencies, assets, source data or distribution change.
