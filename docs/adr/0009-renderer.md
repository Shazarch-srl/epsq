# ADR-0009: Choose the 3D renderer by spike

- Status: Proposed. Recommendation: three.js. Awaiting a maintainer's decision and the
  3D Tiles half of the spike.
- Date: 2026-12-03

## Context

The viewport must show city context (3D Tiles from citydb-3dtiler or pg2b3dm, terrain,
imagery) and thousands of **editable** features with snapping, picking and live updates.

Candidates:

1. **CesiumJS as a library** (not a fork): excellent georeferencing and 3D Tiles; dynamic
   geometry updates are comparatively costly.
2. **three.js + 3DTilesRendererJS**: fast, flexible editing scene; precision must be handled
   with a local origin and relative-to-center coordinates.

## Spike (editable half, 2026-12-03)

Code: `spikes/renderer/`. Both engines draw the same data, follow the same camera path and get
the same edits and pick targets.

- **Data.** 5,000 LoD2 buildings, which are copies of the 3DCityDB sample on a grid in
  EPSG:25833 (`generate-buildings.ts`). They were imported with citydb-tool 1.4.1 in 7 s.
  Each building has 11 surfaces, for 220,000 triangles in total.
- **Geometry path.** `GET /meshes` reads `GEOMETRY_DATA` and PostGIS transforms it to
  EPSG:4978. `@groma/geometry` then triangulates it, and the result is sent as one binary
  mesh batch: 12.8 MB, of which the database query takes about 2.3 s.
- **How each engine draws it.**
  - three.js: one indexed mesh, with an edit updating a sub-range of the buffer.
  - CesiumJS: one batched `Primitive` with an instance per (building, surface class). An edit
    hides the building's instances and draws the new geometry in a small `Primitive` of its
    own.
- **Where it ran.** Headless Chrome 158 with the GPU on (Apple M3 Max, ANGLE Metal),
  1920×1080. `node spikes/renderer/measure.ts` runs it; the numbers are medians, with p95 in
  brackets.

| Measure                           | three.js r187    | CesiumJS 1.148                    |
| --------------------------------- | ---------------- | --------------------------------- |
| Scene build → first frame         | 40 ms            | 2,800–3,150 ms, main thread       |
| Frame interval while orbiting     | 16.7 ms (16.8)   | 16.7 ms (16.8)                    |
| Render call, CPU                  | 0.3 ms (0.4)     | 2.4 ms (4.8)                      |
| Edit (raise one building 3 m)     | 0.3 ms CPU (0.5) | 2.4 ms CPU (5.6), max 15.9        |
| Edit → visible                    | next frame       | next frame                        |
| Pick error at a roof point, 150 m | 0 mm (CPU ray)   | 11.9 mm (19.3), from depth buffer |
| Picked the wrong building         | 0 / 50           | 0 / 50                            |
| Pick time                         | 11.8 ms (no BVH) | 4.6 ms                            |
| JS heap after the run             | ≈ 28 MB          | ≈ 140 MB                          |
| Bundle (gzip)                     | 132 kB           | 1,048 kB + 23 MB static assets    |

Findings:

- **Frame rate does not decide.** At 220k triangles both engines hold vsync on this machine.
  This needs a re-run on a mid-range laptop and with heavier LoD2 data.
- **Cesium's batching blocks the page.** Hand-built `Geometry` cannot be processed in
  Cesium's web workers (`asynchronous: false` is required), so batching 5,000 buildings
  blocks the main thread for about 3 s. three.js uploads the buffers in about 40 ms.
- **Edits are cheap in both.** Both show an edit on the next frame. Cesium needs an overlay
  primitive per edited feature plus bookkeeping to hide the original instances; three.js
  rewrites a buffer range.
- **Cesium's picking fails the 1 cm criterion.** `pickPosition` reads the depth buffer: 12 mm
  median and 20 mm worst case at 150 m. three.js ray-casts the CPU-side triangles, so the
  result is exact to float32 precision (below 0.1 mm within ±2 km of the origin). Precise
  snapping will run on our own geometry either way. A BVH (`three-mesh-bvh`) would cut the
  12 ms pick to under 1 ms.
- **Georeferencing.** Sending EPSG:4978 offsets from a batch origin gives both engines the
  same frame. Cesium places them with a translation; three.js uses them directly, with the
  camera's up vector set to the local vertical. Heights are DHHN normal heights treated as
  ellipsoidal, which is about 40 m off over Berlin. That does not matter without terrain,
  but terrain will need a geoid model.

## Decision

Proposed: three.js for the editing viewport, with 3DTilesRendererJS for city context, behind
the `Viewport` interface in `apps/web`. It is faster to load, lighter, picks exactly, and
edits without primitive bookkeeping. Cesium's advantages (globe, terrain and imagery out of
the box) matter less in an editor that works at block scale.

Not yet measured, and needed before this ADR is accepted:

- 3D Tiles context: 3DTilesRendererJS and Cesium on the same tileset produced from 3DCityDB
  by a tiler. This is also part of verifying ADR-0003.
- A mid-range machine, and real LoD2 data with more surfaces per building.

## Consequences

- Viewport code stays behind a small `Viewport` interface in `apps/web`, so the choice does
  not leak into domain packages.
- `GET /meshes` and the mesh batch format (`@groma/geometry`) are engine-neutral and stay
  whichever engine is chosen. Before production they need compression and area-based
  caching.
