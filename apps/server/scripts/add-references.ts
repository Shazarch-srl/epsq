/**
 * Adds a case's reference layers (its `references.json`: a terrain and map layers, each with its
 * source) to the connected database (PG* environment variables), as the editor would:
 * `node apps/server/scripts/add-references.ts <references.json>`. Files are named relative to it.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { addMapLayer, addTerrain, type NewMapFeature } from "@epsq/db";
import { readGeoTiff } from "@epsq/geometry";
import pg from "pg";

/** A case's `references.json`. */
interface References {
  /** Who adds them. */
  readonly person: string;
  readonly terrain: { readonly file: string; readonly license: string };
  readonly layers: readonly (LayerCommon &
    (
      | {
          readonly kind: "wms" | "wmts" | "xyz";
          readonly service: Readonly<Record<string, unknown>>;
        }
      | { readonly kind: "vector"; readonly file: string; readonly srid: number }
    ))[];
}

interface LayerCommon {
  readonly name: string;
  readonly source: {
    readonly title: string;
    readonly uri: string;
    readonly license: string;
    readonly crs: string;
    readonly capturedAt?: string;
  };
}

const [file] = process.argv.slice(2);
if (file === undefined) {
  console.error("usage: add-references <references.json>");
  process.exit(2);
}
const references: References = JSON.parse(await readFile(file, "utf8"));
const read = async (name: string) => {
  const bytes = await readFile(join(dirname(file), name));
  return { bytes, checksum: `sha256:${createHash("sha256").update(bytes).digest("hex")}` };
};

const db = new pg.Client();
await db.connect();
try {
  await db.query("begin");
  const { person, terrain } = references;
  const dtm = await read(terrain.file);
  const grid = await readGeoTiff(dtm.bytes);
  if (!grid.ok) throw new Error(`${terrain.file}: ${grid.problem}`);
  const { srid, verticalSrid } = grid.grid;
  if (srid === undefined) throw new Error(`${terrain.file} names no CRS`);
  const name = basename(terrain.file);
  await addTerrain(db, {
    name: name.replace(/\.[^.]+$/, ""),
    grid: { ...grid.grid, srid },
    verticalSrid,
    source: { title: name, crs: `EPSG:${srid}`, license: terrain.license, checksum: dtm.checksum },
    person,
  });
  for (const { source, ...layer } of references.layers) {
    if (layer.kind !== "vector") {
      await addMapLayer(db, { ...layer, source, person });
      continue;
    }
    const vector = await read(layer.file);
    const { features } = JSON.parse(vector.bytes.toString("utf8")) as {
      readonly features: readonly NewMapFeature[];
    };
    await addMapLayer(db, {
      kind: "vector",
      name: layer.name,
      srid: layer.srid,
      features: features.map(({ geometry, properties }) => ({ geometry, properties })),
      source: { ...source, checksum: vector.checksum },
      person,
    });
  }
  await db.query("commit");
  console.log(`Added ${name} and ${references.layers.length} map layers as ${person}`);
} finally {
  await db.end();
}
