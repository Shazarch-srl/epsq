# Renderer spike (ADR-0009)

Throwaway code to compare CesiumJS and three.js on the same editable data. Results and
conclusions live in `docs/adr/0009-renderer.md`; delete this folder once that ADR is accepted.

1. Generate and import synthetic buildings into the dev database (stack running):

   ```bash
   node spikes/renderer/generate-buildings.ts <3dcitydb-sample.gml> /tmp/buildings.gml 5000
   docker run --rm --network groma-dev_default -v /tmp:/data:ro 3dcitydb/citydb-tool:1.4.1 \
     import citygml -H db -d groma -u groma -p groma-dev-only /data/buildings.gml
   ```

2. `pnpm --filter @groma/spike-renderer dev` (port 4320; `/api` goes to the server on 4310),
   then open `three.html` or `cesium.html` (`?n=1000` loads fewer buildings).
3. `node spikes/renderer/measure.ts 5000` measures both pages in headless Chrome. Browser
   panes and background tabs throttle animation frames, so their timings are not valid.
