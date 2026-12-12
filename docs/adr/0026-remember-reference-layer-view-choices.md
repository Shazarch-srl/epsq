# ADR-0026: Remember reference layer view choices in the browser

- Status: Proposed
- Date: 2026-12-09

## Context

Terrain grids and vector imports already live in the EPSq schema. Map service definitions
also live there, and the editor requests their images as needed ([ADR-0021](0021-keep-a-dtm-as-a-reference-layer-beside-the-model.md),
[ADR-0022](0022-keep-map-layers-and-facade-images-as-references.md)). The Model panel lists
those same references on every visit. The choices to hide a reference or see through a
terrain layer used to last only until the editor closed.

## Decision

- Remember terrain and map visibility and the terrain's see-through setting in browser
  storage by layer ID. Restore them before drawing references. A layer with no saved
  preference is visible, and terrain is opaque. This is a personal view for this browser
  and site. When terrain is see-through, the raster imagery draped on it is also faded.
  Shared map settings such as opacity and order still come from the server. Turning off
  see-through restores each image’s configured opacity.
- Keep the server's catalog as the list of available references. A removed layer cannot
  reappear because of a saved preference. Terrain and vector files need only be imported
  once. A linked map service must still be reachable to draw its images.
- When a browser refuses to save a setting, apply the change for the current visit and
  report it in the affected section.

## Consequences

- Reopening the editor restores the reference view in the same browser and site. Another
  browser starts with the default view, and clearing site data resets the personal view.
- A future desktop project can use a versioned file that identifies the model connection
  and holds view settings and references to assets that are truly local. Tie the layer
  IDs to a stable database identity before restoring that view. Keep database credentials
  in the OS credential store and database-backed references in the EPSq schema.
