# ADR-0009: Choose the 3D renderer by spike

- Status: Accepted (2026-12-03): three.js with 3DTilesRendererJS.
- Date: 2026-12-03

## Context

The viewport must show city context (3D Tiles from pg2b3dm, terrain,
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
  EPSG:4978. `@gromatica/geometry` then triangulates it, and the result is sent as one binary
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

## Spike (3D Tiles half, 2026-12-03)

- **Tileset.** pg2b3dm 2.28.0 (`geodan/pg2b3dm`, amd64 under emulation) builds the tileset
  from the view `spike_tiles.surfaces` (`spikes/renderer/tiles.sql`). The view holds only
  current versions, uses the same surface rule as `/meshes`, and has one colour per surface
  class. The output is 3D Tiles 1.1 with implicit quadtree tiling and `EXT_mesh_features` +
  `EXT_structural_metadata` carrying `objectid` and `classname`: 67 tiles, 23 MB, built in
  7 s.
- **What each engine uses.** three.js: 3DTilesRendererJS 0.5.4 with `ImplicitTilingPlugin`
  and `GLTFExtensionsPlugin({ metadata: true })`. CesiumJS: `Cesium3DTileset`. Both use a
  screen-space error of 16 px.
- **Two runs.** (a) Tiles only, all 5,000 buildings. (b) Tiles plus 500 editable buildings
  drawn as meshes. Same machine and method as above; each page ran alone, so the JS heap
  figures are comparable.

| Measure                                         | three.js + 3DTilesRendererJS           | CesiumJS 1.148          |
| ----------------------------------------------- | -------------------------------------- | ----------------------- |
| (a) First view fully loaded (local files)       | 560 ms                                 | 200–380 ms              |
| (a) Frame interval while orbiting               | 16.7 ms (16.8)                         | 16.7 ms (16.8)          |
| (a) Render call, CPU                            | 2.5 ms (3.5)                           | 3.2 ms (5.4)            |
| (a) Select a building in the tiles → `objectid` | 30 / 30, 0.4 ms                        | 30 / 30, 3.7–7.5 ms     |
| (a) JS heap                                     | ≈ 80 MB                                | ≈ 130 MB                |
| (b) Render call, CPU                            | 2.2 ms (3.5)                           | 2.7 ms (6.3)            |
| (b) Edit, CPU                                   | 2.8 ms (3.5)                           | 2.7 ms (9.1)            |
| (b) Hide 20 edited buildings in the tiles       | 0 / 20 still pickable (20 / 20 before) | 0 / 20 (20 / 20 before) |
| (b) JS heap                                     | ≈ 75 MB                                | ≈ 150 MB                |

Findings:

- **Both engines handle the context well.** Both hold vsync with the tiles and the editable
  set together. Both read the per-feature metadata written by pg2b3dm, so a building can be
  selected straight from the context. Cesium reaches a fully loaded first view somewhat
  sooner.
- **Hiding edited features in the context is the real difference.** A feature being edited
  must disappear from the tiles, or it shows twice.
  - Cesium does it with one style expression on `${objectid}`, re-applied as tiles load.
  - three.js needs about 40 lines of our own code: it filters each tile's index by
    `_feature_id_0`. That code must also run when a tile becomes visible again, because
    3DTilesRendererJS detaches out-of-view tiles and re-attaches them without reloading. The
    first version missed this and left 12 of 20 hidden buildings pickable.
  - The cost is about 85 ms once (it caches `objectid` per tile) for three.js, and 13–85 ms
    for Cesium, whose style is applied over the next frames.
- **Tiling raises its own problems.**
  - A single far-away feature (the GK4 sample stored as EPSG:25833) made the quadtree root
    span about 50° of longitude, with 14 levels. Deep tiles were then never refined at block
    distances and most buildings were missing. Tiling per project area (`-q`) fixed it.
  - pg2b3dm knows nothing about versions (see ADR-0003): the view or a `-q` filter must
    select current rows.
  - The tileset is a derived product. A materialized view is stale until it is refreshed,
    so tiles must be rebuilt (or patched) after each commit, and features being edited are
    hidden in the meantime.

## Decision

three.js for the editing viewport, with 3DTilesRendererJS for city context, behind
the `Viewport` interface in `apps/web`.

- For editable geometry, it is decisively better: it loads in about 40 ms instead of 3 s
  with the page blocked, picks exactly instead of 12–20 mm off, and edits without primitive
  bookkeeping.
- For the 3D Tiles context, the two are on par in frame cost and metadata picking, and
  three.js uses about half the memory.
- Cesium is better at hiding features in tiles (a style instead of our own code) and at
  globe, terrain and imagery out of the box. These matter less in an editor that works at
  block scale, and the hiding code is small, tested in this spike and contained in the
  viewport.

Still worth checking, but not blocking:

- A mid-range machine, and real LoD2 data with more surfaces per building. Frame rate did
  not discriminate on an M3 Max.
- Terrain and imagery with 3DTilesRendererJS (quantized-mesh plugin, geoid heights).

## Consequences

- Viewport code stays behind a small `Viewport` interface in `apps/web`, so three.js does
  not leak into domain packages and the choice stays reversible.
- `spikes/renderer` has served its purpose. Its numbers live in this ADR, and the folder is
  deleted once the real viewport lands in `apps/web`. The hide-in-tiles and metadata-picking
  code is the reference for that work.
- `GET /meshes` and the mesh batch format (`@gromatica/geometry`) are engine-neutral and stay
  whichever engine is chosen. Before production they need compression and area-based
  caching.
- City context comes from pg2b3dm over a current-only view, tiled per project area. The
  viewport hides features that are being edited, and tiles are rebuilt after commits.
