# Gromatica Blender add-on

Exports selected Blender mesh objects as a Gromatica import package (`manifest.json` +
`geometry.glb` in a ZIP). Gromatica then classifies, validates and sources them as a draft
change set. The contract is in `docs/architecture/blender-interop.md` and ADR-0008.

## Install (Blender 4.2 or later)

Build the extension and install it from disk:

```bash
/Applications/Blender.app/Contents/MacOS/Blender --command extension build --source-dir integrations/blender/gromatica_export --output-dir .
```

Then in Blender: Edit › Preferences › Get Extensions › Install from Disk, and pick the built
`gromatica_export-0.1.0.zip`.

## Use

1. Place the meshes in a local frame whose 0 is a known point of the project CRS (BlenderGIS
   scenes are read automatically).
2. Optionally give an object a custom property `gromatica_class` (e.g. `Building`) as a hint.
3. Select the objects, File › Export › Gromatica import package (.zip), and describe the
   source: what it was made from, when, how accurate.
4. In Gromatica, import the package into a change set, check the proposal and commit.

## Develop

- `gromatica_export/package.py` writes the package without Blender; its tests run with plain
  Python: `python3 -m unittest discover integrations/blender/tests`.
- `scripts/make_test_package.py` builds a photogrammetry-like house headless and exports it
  with the add-on registered from this folder (nothing is installed):

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python integrations/blender/scripts/make_test_package.py -- /tmp/gromatica-package
```
