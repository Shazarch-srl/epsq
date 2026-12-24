import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { err } from "@epsq/core";
import {
  addFacadeImage,
  addMapLayer,
  addTerrain,
  aggregateFeatures,
  attributesOf,
  bboxAround,
  buildingPartsSource,
  classChangeSource,
  containedSurfaces,
  countByClass,
  countMissing,
  countOutsideLists,
  crsParts,
  currentAmong,
  facadeImageBytes,
  failureMessage,
  featureShell,
  featureTable,
  findFeatures,
  getFeature,
  groundAlongOutline,
  groundIn,
  heightsAt,
  knownSrid,
  listFacadeImages,
  listFeatures,
  listMapLayers,
  listTerrains,
  mapFeatureProperties,
  mapFeaturesNear,
  measureRefusal,
  type Queryable,
  readFeatureExtent,
  readGeometryTree,
  readMeshes,
  readOnlyQuery,
  readStoredTextures,
  readTerrainGrid,
  readTexturedPolygons,
  readTextureImage,
  readThemes,
  readVersionMesh,
  reprojectPlan,
  retireFacadeImage,
  retireMapLayer,
  retireTerrain,
  selectFeatures,
  setFacadePoints,
  setMapLayerDisplay,
  terrainMesh,
  toEcef,
  transformBetween,
  transformPoints,
} from "@epsq/db";
import type { Vec3 } from "@epsq/geometry";
import { checkGeometry, footingOf, joinGround, outlinesOf } from "@epsq/validation";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { parseCase, toSteps } from "./case.ts";
import { openDatabase } from "./connection.ts";
import { createEditing } from "./editing.ts";
import { identityFrom } from "./identity.ts";
import type { MapLayerStore } from "./map-layers.ts";
import { missingOf } from "./missing.ts";
import { modelFrom, modelSettingsOf } from "./model-settings.ts";
import { createPool } from "./pool.ts";
import type { ReadStore } from "./reads.ts";
import type { TerrainStore } from "./terrains.ts";
import type { TextureStore } from "./textures.ts";
import { poolTransact } from "./transaction.ts";

// Connection settings come from the standard PG* environment variables (see compose files).
// Node gives each address of a host 250 ms to connect before trying the next; where IPv6 has
// no route (Docker Desktop), one slow IPv4 connect then fails the whole request (ETIMEDOUT).
setDefaultAutoSelectFamilyAttemptTimeout(2000);

const pool = createPool();

/** A setting as a property, absent when its variable is unset or empty, as compose leaves it. */
const setting = <K extends string>(
  key: K,
  value: string | undefined,
): Partial<Record<K, string>> => (value ? ({ [key]: value } as Record<K, string>) : {});

// Who makes every request: the desktop's person (ADR-0031) or, in development, a fixed person.
const identity = identityFrom({
  ...setting("person", process.env.EPSQ_PERSON),
  ...setting("accessToken", process.env.EPSQ_ACCESS_TOKEN),
  ...setting("devPerson", process.env.EPSQ_DEV_PERSON),
});
if (!identity.ok) {
  console.error(identity.error);
  process.exit(1);
}
const { person, accessToken } = identity.value;
console.log(identity.value.summary);

// The database, its registry and the project's completeness profile (ADR-0013), checked as the
// connection check checks them: a database the server cannot work on stops it.
const profilePath = process.env.EPSQ_PROFILE || undefined;
const opened = await openDatabase(pool, {
  ...(profilePath === undefined
    ? {}
    : { profile: JSON.parse(await readFile(profilePath, "utf8")) }),
  // A database that cannot be reached: the shell shows the last line said here.
}).catch((error: unknown) => err(failureMessage(error)));
if (!opened.ok) {
  console.error(`cannot open the database: ${opened.error}`);
  process.exit(1);
}
const { registry, profile, access, crs } = opened.value;
console.log(
  `3DCityDB ${opened.value.citydb}: ${registry.classes.size} classes, ${registry.types.size} data types`,
);
console.log(`profile: ${profile.title} (${profile.id}@${profile.version})`);

// The onboarding case installed with this database (roadmap R2), named only by its stack.
const caseDir = process.env.EPSQ_CASE || undefined;
let installedCase: Parameters<typeof createApp>[0]["installedCase"];
if (caseDir !== undefined) {
  const parsed = parseCase(JSON.parse(await readFile(`${caseDir}/case.json`, "utf8")));
  if (!parsed.ok) {
    console.error(`case ${caseDir}: ${parsed.error}`);
    process.exit(1);
  }
  const check = await readFile(`${caseDir}/check.sql`, "utf8");
  installedCase = {
    ...parsed.value,
    ...(parsed.value.guide === undefined ? {} : { guideDir: `${caseDir}/guide` }),
    // Read-only, as a case's check is; without JIT, which compiles longer than it reads.
    steps: async () => {
      const client = await pool.connect();
      try {
        await client.query("begin read only");
        await client.query("set local jit = off");
        return toSteps((await client.query<Record<string, unknown>>(check)).rows);
      } finally {
        await client.query("rollback").catch(() => undefined);
        client.release();
      }
    },
  };
  console.log(`case: ${parsed.value.title}`);
}

// What the connecting role may do (roadmap R1): an institution's roles decide, not EPSq.
const unmeasurable = measureRefusal(crs);
console.log(
  access.edit
    ? `database role ${access.role}: may edit`
    : `database role ${access.role}: read-only, because ${access.reason}`,
);

const store: ReadStore = {
  registry,
  srid: crs.srid,
  ...(unmeasurable === undefined ? {} : { measureRefusal: unmeasurable }),
  profile,
  completeness: (objectids) => countMissing(pool, registry, profile.required, objectids),
  outsideLists: () => countOutsideLists(pool, profile.codeLists),
  countByClass: () => countByClass(pool),
  listFeatures: (query) => listFeatures(pool, query),
  selectFeatures: (query) => selectFeatures(pool, registry, query),
  aggregate: (query, grouping) => aggregateFeatures(pool, registry, query, grouping),
  featureTable: (query, options) => featureTable(pool, registry, query, options),
  readOnlySql: (text, limits) => readOnlyQuery(pool, text, limits),
  getFeature: async (id) => {
    const feature = await getFeature(pool, registry, id, profile.codeLists);
    // Only the current version can still be completed.
    if (feature === undefined || feature.provenance.terminationDate !== undefined) return feature;
    return { ...feature, missing: await missingOf(pool, registry, profile, feature.objectid) };
  },
  surfaces: (id) => containedSurfaces(pool, id),
  shell: (id) => featureShell(pool, id),
  buildingParts: (id) => buildingPartsSource(pool, registry, id),
  classChangeSource: (id) => classChangeSource(pool, id),
  findFeatures: (query, page) => findFeatures(pool, registry, query, page),
  attributes: (className) => attributesOf(pool, registry, className),
  meshes: (bbox, limit) => readMeshes(pool, bbox, limit),
  versionMesh: (id) => readVersionMesh(pool, id),
  checkGeometry: async (objectid) => {
    const tree = await readGeometryTree(pool, objectid);
    if (tree === undefined) return undefined;
    const footing = footingOf(tree);
    const checked = checkGeometry(tree, footing && (await groundUnder(outlinesOf(footing))));
    // The rules read the database CRS; the view draws where each defect is Earth-centred.
    const ecef = await transformPoints(
      pool,
      checked.findings.flatMap((f) => f.at.flat()),
      "to-ecef",
    );
    let next = 0;
    const findings = checked.findings.map((f) => ({
      ...f,
      at: f.at.map((line) => line.map(() => ecef[next++] as Vec3)), // One back per point sent.
    }));
    return { ...checked, findings };
  },
  extent: (objectids) => readFeatureExtent(pool, objectids),
  texturesOf: async (objectid) => (await readStoredTextures(pool, [objectid])).stored,
  bboxAround: (ecef, radius) => bboxAround(pool, ecef, radius),
  transform: (points, direction) => transformPoints(pool, points, direction),
  reproject: (points, srid) => reprojectPlan(pool, points, srid),
  crsParts: (srid) => crsParts(pool, srid),
  currentAmong: (objectids) => currentAmong(pool, objectids),
  groundIn: (box) => groundIn(pool, box),
};
const tilesDir = process.env.EPSQ_TILES_DIR || undefined;

/** Grids of the layers read lately: a DGM1 tile is 4 MB, read once, never changed. */
const grids = new Map<string, Promise<Awaited<ReturnType<typeof readTerrainGrid>>>>();
const terrainGrid = (id: string) => {
  const cached = grids.get(id) ?? readTerrainGrid(pool, id);
  grids.delete(id);
  grids.set(id, cached);
  for (const old of grids.keys()) if (grids.size > 4) grids.delete(old);
  return cached;
};

// Terrain reference layers (ADR-0021); a layer and its source are stored together.
const terrains: TerrainStore = {
  list: () => listTerrains(pool),
  add: async (terrain) => {
    const added = await poolTransact(pool)(async (tx) => ({
      ok: true,
      value: await addTerrain(tx, terrain),
    }));
    if (!added.ok) throw new Error(added.error);
    return added.value;
  },
  retire: (id, person) => retireTerrain(pool, id, person),
  mesh: (id, side, near) => terrainMesh(pool, id, side, near),
  knownSrid: (srid) => knownSrid(pool, srid),
  toEcef: (points, srid) => toEcef(pool, points, srid),
  databaseSrid: crs.srid,
  ground: (points) => groundAlongOutline(pool, points, crs.srid, terrainGrid),
};

/** A transaction for one write, its value or its error thrown. */
const inTransaction = async <T>(write: (tx: Queryable) => Promise<T>): Promise<T> => {
  const done = await poolTransact(pool)(async (tx) => ({ ok: true, value: await write(tx) }));
  if (!done.ok) throw new Error(done.error);
  return done.value;
};

// Map layers, facade images and heights side by side (ADR-0022).
const mapLayers: MapLayerStore = {
  list: () => listMapLayers(pool),
  // A layer, its source and its features are stored together or not at all.
  add: (layer) => inTransaction((tx) => addMapLayer(tx, layer)),
  display: (id, display) => setMapLayerDisplay(pool, id, display),
  retire: (id, person) => retireMapLayer(pool, id, person),
  featuresNear: async (id, near, radius, terrain) => {
    const grid = terrain === undefined ? undefined : await terrainGrid(terrain);
    return mapFeaturesNear(pool, id, near, radius, {
      ...(grid === undefined ? {} : { terrain: grid }),
      // Beyond it the view says there are more.
      limit: 5000,
    });
  },
  properties: (id, index) => mapFeatureProperties(pool, id, index),
  knownSrid: (s) => knownSrid(pool, s),
  fromEcef: (points, to) => transformBetween(pool, points, 4978, to),
  // References within 3 m in plan of the point.
  heights: (point) => heightsAt(pool, point, 3, terrainGrid),
  facadeImages: (surface) => listFacadeImages(pool, surface === undefined ? {} : { surface }),
  addFacadeImage: (image) => inTransaction((tx) => addFacadeImage(tx, image)),
  facadeImage: (id) => facadeImageBytes(pool, id),
  setFacadePoints: (id, points) => setFacadePoints(pool, id, points),
  retireFacadeImage: (id, person) => retireFacadeImage(pool, id, person),
};

// Textures of the model, for the 3D view (ADR-0025).
const textures: TextureStore = {
  themes: () => readThemes(pool),
  polygons: async ({ near, radius, theme, limit }) =>
    readTexturedPolygons(pool, { bbox: await bboxAround(pool, near, radius), theme, limit }),
  image: (id) => readTextureImage(pool, id),
};

/** The terrain along each ring a feature stands on, joined: is it on the ground (R6). */
const groundUnder = async (outlines: readonly (readonly (readonly [number, number])[])[]) =>
  joinGround(await Promise.all(outlines.map((outline) => terrains.ground(outline))));

const editing = createEditing({
  registry,
  profile,
  transact: poolTransact(pool),
  newId: randomUUID,
  now: () => new Date(),
  ledger: access.ledger,
  groundUnder,
});

// The command bar's model (ADR-0014), off unless set up. The key is never logged.
let assistant: ReturnType<typeof modelFrom>;
const setModel = (variables: Readonly<Record<string, string | undefined>>) => {
  assistant = modelFrom(modelSettingsOf(variables));
  console.log(
    assistant === undefined
      ? "command bar: no model is set up"
      : assistant.ok
        ? `command bar: ${assistant.value.provider} ${assistant.value.model}`
        : `command bar: off. ${assistant.error}`,
  );
};
setModel(process.env);
// The desktop's shell sends the person's model once the server listens and whenever it changes
// (ADR-0034), so that nothing under way is cut off by a restart. Only Electron gives the port.
const { parentPort } = process as {
  readonly parentPort?: {
    on(
      event: "message",
      listener: (message: { readonly data: Record<string, string> }) => void,
    ): void;
  };
};
parentPort?.on("message", (message) => setModel(message.data));

const port = Number(process.env.PORT ?? 4310);
serve(
  {
    fetch: createApp({
      version: "0.0.0",
      store,
      editing,
      terrains,
      mapLayers,
      textures,
      ...(person === undefined ? {} : { person }),
      ...(accessToken === undefined ? {} : { accessToken }),
      ...(tilesDir === undefined ? {} : { tilesDir }),
      ...(installedCase === undefined ? {} : { installedCase }),
      assistant: () => assistant,
      ...(access.reason === undefined ? {} : { readOnly: access.reason }),
    }).fetch,
    port,
    // Only this computer reaches it (ADR-0034), except inside a development container.
    hostname: process.env.EPSQ_HOST || "127.0.0.1",
  },
  // The port actually taken: the desktop starts the server on port 0, any free one.
  (info) => {
    console.log(`epsq server listening on http://localhost:${info.port}`);
  },
);
