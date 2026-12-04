# Blender interoperability

Blender prepares spatial raw material; Gromatica turns it into classified, validated, sourced
CityGML (ADR-0008).

## Gromatica import package (v1, draft)

A `.zip` with:

```
manifest.json
geometry.glb
```

`manifest.json`:

```json
{
  "format": "groma-import-package",
  "version": 1,
  "crs": "EPSG:25833",
  "origin": [292345.12, 4641234.56, 0.0],
  "units": "m",
  "source": {
    "title": "Photogrammetry block 12, flight 2026-10",
    "kind": "import",
    "capturedAt": "2026-10-14",
    "accuracyMeters": 0.05,
    "license": "internal",
    "blenderFile": { "name": "block12.blend", "sha256": "…" }
  },
  "objects": [{ "name": "Balcony.003", "node": 4, "hint": { "class": "BuildingInstallation" } }]
}
```

- `origin` is added to glTF coordinates (Blender works in a local frame) to obtain CRS
  coordinates. glTF Y-up is converted to Z-up on import.
- `hint` is optional and advisory; classification is confirmed in Gromatica.

## Add-on scope

Select objects → fill source fields (prefilled from the scene) → write package, or send it to a
running Gromatica server. Nothing else. Origin and CRS are read from BlenderGIS / scene properties
when present.
