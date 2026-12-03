/**
 * Writes a CityGML 3.0 file with N copies of the 3DCityDB LoD2 sample building on a grid in
 * EPSG:25833 (Berlin), each with unique gml:ids, for the renderer spike (ADR-0009).
 *
 * node spikes/renderer/generate-buildings.ts <sample.gml> <out.gml> [count=5000]
 */
import { readFileSync, writeFileSync } from "node:fs";

const [samplePath, outPath, countArg] = process.argv.slice(2);
if (samplePath === undefined || outPath === undefined) {
  throw new Error("usage: generate-buildings.ts <sample.gml> <out.gml> [count]");
}
const count = Number(countArg ?? 5000);
const SPACING = 25; // metres; the sample is about 16 m × 13 m
const ORIGIN = { x: 391_000, y: 5_820_000, z: 35 }; // Berlin-Mitte, EPSG:25833 / DHHN2016

const sample = readFileSync(samplePath, "utf8");
const start = sample.indexOf("<cityObjectMember>");
const end = sample.lastIndexOf("</cityObjectMember>") + "</cityObjectMember>".length;
const member = sample.slice(start, end);

// Sample lower corner, so copies start at ORIGIN.
const lower = /<gml:lowerCorner>([^<]+)</.exec(sample)?.[1]?.split(/\s+/).map(Number);
if (lower === undefined || lower.length !== 3) throw new Error("sample has no envelope");
const [x0, y0, z0] = lower as [number, number, number];

const side = Math.ceil(Math.sqrt(count));
const parts: string[] = [];
for (let i = 0; i < count; i++) {
  const dx = ORIGIN.x - x0 + (i % side) * SPACING;
  const dy = ORIGIN.y - y0 + Math.floor(i / side) * SPACING;
  const dz = ORIGIN.z - z0;
  parts.push(
    member
      .replace(/gml:id="([^"]+)"/g, `gml:id="$1_${i}"`)
      .replace(/xlink:href="#([^"]+)"/g, `xlink:href="#$1_${i}"`)
      .replace(/<gml:name>([^<]+)<\/gml:name>/g, `<gml:name>$1_${i}</gml:name>`)
      .replace(/<gml:posList>([^<]+)<\/gml:posList>/g, (_, list: string) => {
        const shifted = list
          .trim()
          .split(/\s+/)
          .map((v, k) => (Number(v) + (k % 3 === 0 ? dx : k % 3 === 1 ? dy : dz)).toFixed(3));
        return `<gml:posList>${shifted.join(" ")}</gml:posList>`;
      }),
  );
}

const extent = (side - 1) * SPACING + 20;
const header = sample
  .slice(0, start)
  .replace(/srsName="[^"]+"/, 'srsName="http://www.opengis.net/def/crs/EPSG/0/25833"')
  .replace(/<gml:lowerCorner>[^<]+</, `<gml:lowerCorner>${ORIGIN.x} ${ORIGIN.y} ${ORIGIN.z}<`)
  .replace(
    /<gml:upperCorner>[^<]+</,
    `<gml:upperCorner>${ORIGIN.x + extent} ${ORIGIN.y + extent} ${ORIGIN.z + 20}<`,
  );
writeFileSync(outPath, `${header}${parts.join("\n  ")}${sample.slice(end)}`);
console.log(`wrote ${count} buildings to ${outPath}`);
