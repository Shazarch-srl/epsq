# Renderer spike (ADR-0009)

Throwaway code to compare CesiumJS and three.js on the same editable data. Results and
conclusions live in `docs/adr/0009-renderer.md` (accepted: three.js). Delete this folder once
the real viewport lands in `apps/web`.

1. Generate and import synthetic buildings into the dev database (stack running):

   ```bash
   node spikes/renderer/generate-buildings.ts <3dcitydb-sample.gml> /tmp/buildings.gml 5000
   docker run --rm --network groma-dev_default -v /tmp:/data:ro 3dcitydb/citydb-tool:1.4.1 \
     import citygml -H db -d groma -u groma -p groma-dev-only /data/buildings.gml
   ```

2. Build the 3D Tiles context with pg2b3dm from a current-only view (`tiles.sql`, its own
   schema; the citydb schema is never altered):

   ```bash
   docker compose -f compose-dev.yaml --env-file .env.dev exec -T db psql -U groma -d groma < spikes/renderer/tiles.sql
   docker run --rm --platform linux/amd64 --network groma-dev_default -e PGPASSWORD=groma-dev-only \
     -v "$PWD/spikes/renderer/tiles:/app/output" geodan/pg2b3dm:2.28.0 \
     --connection "Host=db;Username=groma;Database=groma;CommandTimeOut=0" \
     -t spike_tiles.surfaces -c geom -a objectid,classname --shaderscolumn shader \
     -q "geom && st_makeenvelope(390990,5819990,392800,5821800,25833)"
   ```

   Restrict the area (`-q`): a single far-away feature makes the quadtree root huge, the
   tree deep, and the deep tiles are then never refined at street-block distances.

3. `pnpm --filter @gromatica/spike-renderer dev` (port 4320; `/api` goes to the server on 4310),
   then open `three.html` or `cesium.html`. Query: `n` buildings in the editable batch,
   `tiles=1` adds the tileset, `meshes=0` leaves the batch undrawn (tiles only).
4. `node spikes/renderer/measure.ts 5000 three,cesium "tiles=1&meshes=0"` measures pages in
   headless Chrome (`SCREENSHOTS=<dir>`, `SHOW_CONSOLE=1` help debugging). Browser
   panes and background tabs throttle animation frames, so their timings are not valid.
