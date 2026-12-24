# Third-party licences and notices

This document records third-party material in EPSq and the licences declared for the exact
versions in the lockfile. It is not a licence for EPSq itself: see [LICENSE](LICENSE) and
the separate [Blender add-on licence](integrations/blender/epsq_export/LICENSE). Preserve
these notices when redistributing the corresponding material.

## Scope of the reviewed distributions

EPSq is distributed as its Git repository and as the EPSq Desktop installers (ADR-0034). The
separately obtained 3DCityDB images are other distributions. `Dockerfile` makes a local
development image only, which is not distributed. The source release contains no Docker image, AdV code list or database snapshot.

The EPSq Desktop installers (`pnpm --filter @epsq/desktop dist`, ADR-0032) ship Electron
45.7.0's Chromium and Node with Electron's `LICENSE` and `LICENSES.chromium.html`, which
electron-builder copies into every build; the server's production modules listed under
"Server distribution notices", bundled into the app's `lib/`; the web build with its
`third-party-licenses.txt`; 3DCityDB's setup scripts from `packages/db/citydb` with their
`LICENSE`; and EPSq's own `LICENSE` and this file among the app's resources. The Windows
installer is made with NSIS, whose stub is under the zlib/libpng licence. Rolldown and
electron-builder only build the installers and are not shipped. PostgreSQL and PostGIS are
installed by the person, not shipped. The Berlin Mitte example (`example/`, ADR-0033) ships
the Berlin tile's model, terrain and cadastral building footprints as rows, with each source and its
licence recorded among them, and the tutorial; it ships no AdV code list, which the app
downloads from its publisher for the person who makes the example.

## Material and provenance

- **3DCityDB v5.2.0 metadata fixture:** `packages/schema/fixtures/citydb-metadata.json`
  contains metadata exported from a 3DCityDB reference database. The upstream
  [v5.2.0 README](https://github.com/3dcitydb/3dcitydb/blob/v5.2.0/README.md) declares
  Apache-2.0; its [licence](https://github.com/3dcitydb/3dcitydb/blob/v5.2.0/LICENSE)
  is included in this repository as [LICENSE](LICENSE). The fixture is a structured export,
  not a copy of the complete database.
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
  ATOM download service.
- **Berlin building footprints:** `cases/berlin-mitte/map/building-footprints.geojson`
  contains two features from the [ALKIS Berlin Gebäude WFS](https://daten.berlin.de/datensaetze/alkis-berlin-gebaude-wfs-728b368a),
  published under [Datenlizenz Deutschland – Zero – Version 2.0](https://www.govdata.de/dl-de/zero-2-0).
  The snapshot date, request, changes and checksum are recorded in
  [the layer's README](cases/berlin-mitte/map/README.md).
- **Berlin orthophotos:** the example links Berlin's `truedop_2024` WMS, whose capabilities
  state the same licence. No image is included.
- **Gallery:** `docs/images/` includes screenshots of the Berlin model and terrain as described
  in [the gallery notes](docs/images/README.md); the fictional survey is identified there.
  The icons in the screenshots and web bundle use Material Design Icons via `@mdi/js`; the
  [upstream licence](https://github.com/Templarian/MaterialDesign-JS/blob/master/LICENSE) is
  Apache-2.0 (see [Icons](#icons)).
- **Roma Tre University logo:** `docs/images/roma-tre-on-white.svg` adds a white background
  and margin to the original artwork. The [12 December 2024 Wikimedia Commons file](https://commons.wikimedia.org/wiki/File:Roma_Tre_University_logo.svg#filehistory)
  (SHA-1 `4c5191140dd718dbf6da6e42e59f17a2c896876c`) credits Roma Tre University for the
  original and Pantarch for the vector. Commons marks the artwork as public domain for
  copyright purposes. The logo is a registered trademark of Roma Tre University, whose
  [visual identity guidelines](https://www.uniroma3.it/ateneo/comunicazione/identita-visiva/)
  describe the terms for its use. The university has authorised the use of its logo in
  the EPSq README.
- **AdV code lists:** the Berlin case's `BuildingFunctionTypeAdV.xml` and `RoofTypeTypeAdV.xml`
  are published by AdV in the [GDI-DE repository](https://repository.gdi-de.org/schemas/adv/citygml/Codelisten/).
  Neither the files nor the pages that publish them state terms of reuse, so EPSq does not
  distribute them: `load.sh` and the desktop app download them from that repository, pinned by
  SHA-256, on the computer of the person who uses them. Ask the
  [AdV contact office](https://www.adv-online.de/de/kontakt) before redistributing them.
- **Terrain test fixtures:** `packages/geometry/src/terrain-fixtures/grid.asc` contains a
  synthetic 7 × 5 plane. Its heights are `(345 + column - row) / 10` at zero-based indices,
  with one missing cell at column 2, row 2. A GDAL export to XYZ verifies all 35 cells in
  each of the first five GeoTIFF fixtures against this formula. The integer LZW variant scales the
  valid heights by 100. Git introduced these six files together in `26700e1`.
  `two-bands-float.tif` (the plane in both bands) and `sparse.tif` (the plane in one corner of
  an otherwise empty 32 × 32 raster) were made from `plain.tif` with GDAL. The real Berlin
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

The editor's Vite build generates `third-party-licenses.txt` alongside the web assets.
For the reviewed build it includes 3d-tiles-renderer 0.5.4, @mdi/js 7.4.47, earcut 3.2.4,
react 19.3.1, react-dom 19.3.1, scheduler 0.28.0, sql.js 1.17.0 and three 0.187.0,
with the licence text available in each package. sql.js also distributes a WebAssembly
asset; its README identifies SQLite as public domain. The build-generated file does not
establish the provenance of each glyph or every item embedded in a binary asset.

## Server distribution notices

The following texts are taken from the installed production packages selected by
`pnpm --filter @epsq/server --prod list --depth Infinity --json` on 2026-12-23. The
installers, which bundle these packages, must retain these notices when they change. `pg-types` and `pgpass`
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

### jpeg-js@0.4.4 (BSD-3-Clause, with Apache-2.0 and BSD-3-Clause parts)

Source: package `LICENSE`, then the notices at the head of `lib/encoder.js` (ported to
JavaScript by Andreas Ritter, www.bytestrom.eu, 2009) and of `lib/decoder.js`, whose Apache
License 2.0 text is that of EPSq's own [LICENSE](LICENSE).

```text
Copyright (c) 2014, Eugene Ware
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in the
   documentation and/or other materials provided with the distribution.
3. Neither the name of Eugene Ware nor the names of its contributors
   may be used to endorse or promote products derived from this software
   without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY EUGENE WARE ''AS IS'' AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL EUGENE WARE BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

```text
Copyright (c) 2008, Adobe Systems Incorporated
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

* Redistributions of source code must retain the above copyright notice,
  this list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright
  notice, this list of conditions and the following disclaimer in the
  documentation and/or other materials provided with the distribution.

* Neither the name of Adobe Systems Incorporated nor the names of its
  contributors may be used to endorse or promote products derived from
  this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS
IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

```text
Copyright 2011 notmasteryet

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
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

### sax@1.6.1 (BlueOak-1.0.0)

Source: package `LICENSE.md`, whose text is at <https://blueoakcouncil.org/license/1.0.0>.

```text
# Blue Oak Model License

Version 1.0.0

## Purpose

This license gives everyone as much permission to work with
this software as possible, while protecting contributors
from liability.

## Acceptance

In order to receive this license, you must agree to its
rules.  The rules of this license are both obligations
under that agreement and conditions to your license.
You must not do anything with this software that triggers
a rule that you cannot or will not follow.

## Copyright

Each contributor licenses you to do everything with this
software that would otherwise infringe that contributor's
copyright in it.

## Notices

You must ensure that everyone who gets a copy of
any part of this software from you, with or without
changes, also gets the text of this license or a link to
<https://blueoakcouncil.org/license/1.0.0>.

## Excuse

If anyone notifies you in writing that you have not
complied with [Notices](#notices), you can keep your
license by taking all practical steps to comply within 30
days after the notice.  If you do not do so, your license
ends immediately.

## Patent

Each contributor licenses you to do everything with this
software that would otherwise infringe any patent claims
they can license or become able to license.

## Reliability

No contributor can revoke this license.

## No Liability

***As far as the law allows, this software comes as is,
without any warranty or condition, and no contributor
will be liable to anyone for any damages related to this
software or this license, under any kind of legal claim.***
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
2026-12-12. Expressions are copied from installed package metadata or, for packages not
installed on the audit host, from the exact npm registry version. `Local` does not mean the
package is in a production artifact; platform, development and optional dependencies are
included. Package contents, nested assets, notices and licence compatibility still need
review where applicable. Registry metadata: `https://registry.npmjs.org/<package>/<version>`.

Lockfile SHA-256: `0dac832e481994636a66a31eedec53c878be63d31e557ffd0a503ef5d73985c4`.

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
| `debug`                                 | `4.4.3`         | `MIT`                     | Local    |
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
| `graceful-fs`                           | `4.2.12`        | `ISC`                     | Local    |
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
| `jpeg-js`                               | `0.4.4`         | `BSD-3-Clause`            | Local    |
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
| `ms`                                    | `2.1.3`         | `MIT`                     | Local    |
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
| `semver`                                | `7.8.6`         | `ISC`                     | Local    |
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

- 3DCityDB `3dcitydb/3dcitydb-pg:17-3.4-5.2.0`, `3dcitydb/citydb-tool:2.0.0`,
  and `node:22-alpine` are separate distributions, not npm packages
  covered by the table. [3DCityDB](https://github.com/3dcitydb/3dcitydb/blob/v5.2.0/README.md)
  and [citydb-tool](https://github.com/3dcitydb/citydb-tool) declare Apache-2.0 for their
  own projects. Base images additionally contain operating-system libraries and other
  components with their own terms. EPSq publishes no image and redistributes none: each person
  obtains them from their publisher. Redistributing one needs its own review.
- val3dity 2.7.0 (<https://github.com/tudelft3d/val3dity>, GPL-3.0) is an external program. The
  recipe in `cases/val3dity` downloads its source and builds a local image to compare results
  with; EPSq neither links it nor distributes the image.
- Blender is an external application. EPSq's add-on is separately GPL-3.0-or-later; its
  source directory contains the licence text. Blender is not included in EPSq's distributions.

## Icons

The editor's 105 icons come from [`@mdi/js`](https://www.npmjs.com/package/@mdi/js) 7.4.47 by
Pictogrammers, which include icons by Google and by the community's authors.
[Pictogrammers' licence page](https://pictogrammers.com/docs/general/license/) gives them under
Apache-2.0 and excludes the Brand / Logos category; a Pictogrammers collaborator
[confirmed](https://github.com/Templarian/MaterialDesign/issues/5777) that non-brand icons are
Apache-2.0. The package's metadata (`@mdi/svg` 7.4.47, `meta.json`) tags none of the 105 as a
brand or a logo. The Vite build includes the package's licence text.

## Checks for each release

1. Keep the AdV code lists, database snapshots that hold them and the Docker images out of the
   release's files.
2. Compare the installed app's modules with the notices above, and regenerate the web notices
   and these when dependencies, assets, source data or what is distributed change.
3. Repeat the brand and logo check when the imported icons change.
4. Before distributing a package that is only a build tool today, check its notices and any
   binary it bundles: some have no licence file of their own.
