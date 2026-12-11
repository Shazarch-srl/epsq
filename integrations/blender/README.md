# EPSq Blender add-on

Exports selected Blender mesh objects as an EPSq import package (`manifest.json` +
`geometry.glb` in a ZIP). EPSq then classifies, validates and sources them as a draft
change set. See the [package format](../../docs/architecture/imports.md#blender-import-package)
and [ADR-0008](../../docs/adr/0008-blender-is-a-source.md).

## Licence

Copyright 2026 Shazarch s.r.l. and the EPSq contributors. The add-on in `epsq_export/` is licensed under the GNU
General Public License, version 3 or (at your option) any later version. See
[`epsq_export/LICENSE`](epsq_export/LICENSE). The rest of EPSq is licensed separately;
see the [repository licence notes](../../README.md#licence).

## Install (Blender 4.2 or later)

Build the extension and install it from disk:

```bash
/Applications/Blender.app/Contents/MacOS/Blender --command extension build --source-dir integrations/blender/epsq_export --output-dir .
```

Then in Blender: Edit › Preferences › Get Extensions › Install from Disk, and pick the built
`epsq_export-0.1.0.zip`.

## Use

1. Place the meshes in a local frame whose 0 is a known point of the project CRS (BlenderGIS
   scenes are read automatically).
2. Optionally give an object a custom property `epsq_class` (e.g. `Building`) as a hint.
3. Select the objects, File › Export › EPSq import package (.zip), and describe the
   source: what it was made from, when, how accurate.
4. In EPSq, import the package into a change set, check the proposal and commit.

## Develop

- `epsq_export/package.py` writes the package without Blender; its tests run with plain
  Python: `python3 -m unittest discover integrations/blender/tests`.
- `scripts/make_test_package.py` builds a photogrammetry-like house headless and exports it
  with the add-on registered from this folder (nothing is installed):

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python integrations/blender/scripts/make_test_package.py -- /tmp/epsq-package
```
