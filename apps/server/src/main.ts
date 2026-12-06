import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  attributesOf,
  bboxAround,
  countByClass,
  countMissing,
  findFeatures,
  getFeature,
  groundIn,
  listFeatures,
  loadRegistry,
  probeAccess,
  readMeshes,
  reprojectPlan,
  selectFeatures,
  transformPoints,
} from "@epsq/db";
import { NO_PROFILE, type Profile, parseProfile } from "@epsq/validation";
import { serve } from "@hono/node-server";
import pg from "pg";
import { createApp, type ReadStore } from "./app.ts";
import { anthropicProvider, type ChatProvider, openAiProvider } from "./assistant.ts";
import { createEditing } from "./editing.ts";
import { poolTransact } from "./transaction.ts";

// Connection settings come from the standard PG* environment variables (see compose files).
const pool = new pg.Pool();
const registry = await loadRegistry(pool);
console.log(`registry: ${registry.classes.size} classes, ${registry.types.size} data types`);

// The project's completeness profile (ADR-0013): a JSON file, checked against the registry.
// A profile that does not fit the database stops the server rather than check the wrong things.
const profilePath = process.env.GROMA_PROFILE || undefined;
let profile: Profile = NO_PROFILE;
if (profilePath !== undefined) {
  const parsed = parseProfile(JSON.parse(await readFile(profilePath, "utf8")), registry);
  if (!parsed.ok) {
    console.error(`profile ${profilePath} does not fit the database:\n${parsed.error.join("\n")}`);
    process.exit(1);
  }
  profile = parsed.value;
}
console.log(`profile: ${profile.title} (${profile.id}@${profile.version})`);

const srid = (await pool.query<{ srid: number }>("select srid from citydb.database_srs")).rows[0]
  ?.srid;
if (srid === undefined) throw new Error("citydb.database_srs is empty: is this a 3DCityDB?");

// What the connecting role may do (roadmap R1): an institution's roles decide, not EPSq.
const access = await probeAccess(pool);
console.log(
  access.edit
    ? `database role ${access.role}: may edit`
    : `database role ${access.role}: read-only, because ${access.reason}`,
);

const store: ReadStore = {
  registry,
  srid,
  profile,
  completeness: (objectids) => countMissing(pool, registry, profile.required, objectids),
  countByClass: () => countByClass(pool),
  listFeatures: (query) => listFeatures(pool, query),
  selectFeatures: (query) => selectFeatures(pool, registry, query),
  getFeature: (id) => getFeature(pool, registry, id, profile.codeLists),
  findFeatures: (query, page) => findFeatures(pool, registry, query, page),
  attributes: (className) => attributesOf(pool, registry, className),
  meshes: (bbox, limit) => readMeshes(pool, bbox, limit),
  bboxAround: (ecef, radius) => bboxAround(pool, ecef, radius),
  transform: (points, direction) => transformPoints(pool, points, direction),
  reproject: (points, srid) => reprojectPlan(pool, points, srid),
  groundIn: (box) => groundIn(pool, box),
};
const tilesDir = process.env.GROMA_TILES_DIR || undefined;

const editing = createEditing({
  registry,
  profile,
  transact: poolTransact(pool),
  newId: randomUUID,
  now: () => new Date(),
  ledger: access.ledger,
});

// ADR-0011: a trusted proxy header in production; a fixed person only in development.
const authHeader = process.env.GROMA_AUTH_HEADER || undefined;
const devPerson = process.env.GROMA_DEV_PERSON || undefined;
const identify = (headers: Headers) =>
  authHeader === undefined ? devPerson : headers.get(authHeader)?.trim() || undefined;
console.log(
  authHeader !== undefined
    ? `people identified by the ${authHeader} header`
    : devPerson !== undefined
      ? `development: every request is made by ${devPerson}`
      : "no person is identified: the API is read-only",
);

// The command bar's model (ADR-0014), off unless configured. The key is never logged.
const llm = {
  provider: process.env.GROMA_LLM_PROVIDER || undefined,
  model: process.env.GROMA_LLM_MODEL || undefined,
  apiKey: process.env.GROMA_LLM_API_KEY || undefined,
  baseUrl: process.env.GROMA_LLM_BASE_URL || undefined,
};
let assistant: ChatProvider | undefined;
if (llm.provider !== undefined && llm.model !== undefined) {
  const base = llm.baseUrl === undefined ? {} : { baseUrl: llm.baseUrl };
  if (llm.provider === "anthropic" && llm.apiKey !== undefined) {
    assistant = anthropicProvider({ apiKey: llm.apiKey, model: llm.model, ...base });
  } else if (llm.provider !== "anthropic") {
    assistant = openAiProvider({
      provider: llm.provider,
      model: llm.model,
      ...base,
      ...(llm.apiKey === undefined ? {} : { apiKey: llm.apiKey }),
    });
  }
}
console.log(
  assistant === undefined
    ? "command bar: no model configured"
    : `command bar: ${assistant.provider} ${assistant.model}`,
);

const port = Number(process.env.PORT ?? 4310);
serve(
  {
    fetch: createApp({
      version: "0.0.0",
      store,
      editing,
      identify,
      ...(tilesDir === undefined ? {} : { tilesDir }),
      ...(assistant === undefined ? {} : { assistant }),
      ...(access.reason === undefined ? {} : { readOnly: access.reason }),
    }).fetch,
    port,
  },
  () => {
    console.log(`epsq server listening on http://localhost:${port}`);
  },
);
