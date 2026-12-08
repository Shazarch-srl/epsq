import { randomUUID } from "node:crypto";
import {
  type ChangeSetStatus,
  type ClassCount,
  type FeatureDetail,
  type FeatureQuery,
  type FeatureSummary,
  MAX_OBJECTIDS,
  parseFeatureQuery,
  type SourceKind,
} from "@epsq/core";
import type {
  AttributeInUse,
  CodeListCount,
  ContainedSurface,
  FeatureExtent,
  RequirementCount,
  SelectionQuery,
} from "@epsq/db";
import type { BuildingPartsSource, Shell3 } from "@epsq/geometry";
import { encodeMeshBatch, type MeshBatch, type Vec2, type Vec3 } from "@epsq/geometry";
import { codelistViews, isSubclass, propertyViews, type Registry, typeViews } from "@epsq/schema";
import type { GeometryCheck, Profile } from "@epsq/validation";
import { serveStatic } from "@hono/node-server/serve-static";
import { type Context, Hono } from "hono";
import { type ChatProvider, converse } from "./assistant.ts";
import type { CaseInfo, CaseStep } from "./case.ts";
import type { Editing } from "./editing.ts";
import {
  draftFootprints,
  openFootprints,
  parseFootprintMapping,
  suggestGround,
} from "./footprints.ts";
import { draftImport, parseMapping, proposeMapping, readImportPackage } from "./imports.ts";
import { type MapLayerStore, routeMapLayers } from "./map-layers.ts";
import { routeMcp, toolsFor } from "./mcp.ts";
import { routeTerrains, type TerrainStore } from "./terrains.ts";
import type { Outcome } from "./transaction.ts";

type BBox = readonly [number, number, number, number];

/** What the API needs from the database; injected so routes are testable without one. */
export interface ReadStore {
  readonly registry: Registry;
  /** The database CRS's EPSG code. */
  readonly srid: number;
  /** The project's completeness profile (NO_PROFILE when it has none). */
  readonly profile: Profile;
  /**
   * Per profile requirement and concrete class: features, and features missing it; only
   * the features named by `objectids`, when given.
   */
  completeness(objectids?: readonly string[]): Promise<RequirementCount[]>;
  /** Per property the profile binds to a code list: features with it, and with a code outside. */
  outsideLists(): Promise<CodeListCount[]>;
  countByClass(): Promise<ClassCount[]>;
  /** Top-level features of a class, or of all, whose name or objectid holds `search`. */
  listFeatures(query: {
    className?: string | undefined;
    search?: string | undefined;
    limit: number;
    offset: number;
  }): Promise<FeatureSummary[]>;
  getFeature(id: number): Promise<FeatureDetail | undefined>;
  /** The surfaces a current feature contains, for the roof tool; undefined if not current. */
  surfaces(id: number): Promise<ContainedSurface[] | undefined>;
  /** A current feature's shell with its openings, for the opening tool; undefined if not current. */
  shell(id: number): Promise<Shell3 | undefined>;
  buildingParts(id: number): Promise<BuildingPartsSource>;
  /** Attributes with values in the current features of a class (top-level ones without). */
  attributes(
    className: string | undefined,
  ): Promise<{ attributes: AttributeInUse[]; sample?: number }>;
  /**
   * Current features a query finds: a page of them (named unless `names` is false), and how
   * many match, up to a cap past which `more` is set.
   */
  findFeatures(
    query: FeatureQuery,
    page: { limit: number; offset: number; names?: boolean },
  ): Promise<{ total: number; more?: true; features: FeatureSummary[] }>;
  selectFeatures(query: SelectionQuery): Promise<{ total: number; objectids: string[] }>;
  /** Meshes of top-level features meeting `bbox` (database CRS). */
  meshes(bbox: BBox, limit: number): Promise<MeshBatch>;
  /** One feature version's mesh, terminated ones included; undefined without geometry. */
  versionMesh(id: number): Promise<MeshBatch | undefined>;
  /**
   * A current feature's geometry checked as stored, where each defect is given Earth-centred;
   * undefined when it is not current.
   */
  checkGeometry(objectid: string): Promise<GeometryCheck | undefined>;
  extent(objectids: readonly string[]): Promise<FeatureExtent | undefined>;
  /** The square of half-side `radius` around an Earth-centred point, in the database CRS. */
  bboxAround(ecef: Vec3, radius: number): Promise<BBox>;
  /** Points between the database CRS and EPSG:4978. */
  transform(points: readonly Vec3[], direction: "to-ecef" | "to-database"): Promise<Vec3[]>;
  /** Plan points from EPSG:`srid` into the database CRS; undefined for an unknown CRS. */
  reproject(points: readonly Vec2[], srid: number): Promise<Vec2[] | undefined>;
  /** The likely ground height in a plan box of the database CRS, from the features there. */
  groundIn(box: BBox): Promise<number | undefined>;
}

const MAX_PAGE = 200;
const MAX_MESH_FEATURES = 10_000;
const MAX_RADIUS = 5_000;
/** Enough for a few dozen buildings being drawn at once. */
const MAX_TRANSFORM_POINTS = 20_000;

/** HTTP API. Handlers stay thin: parse, delegate, respond. */
export function createApp(deps: {
  readonly version: string;
  readonly store?: ReadStore;
  /** Directory of a 3D Tiles tileset shown as context (ADR-0009); served under /tiles. */
  readonly tilesDir?: string;
  readonly editing?: Editing;
  /** The person making the request (ADR-0011), or undefined when nobody is identified. */
  readonly identify?: (headers: Headers) => string | undefined;
  /** Unique suffixes for objectids the MCP tools make; random unless a test fixes them. */
  readonly newId?: () => string;
  /** The model behind the editor's command bar, when one is configured. */
  readonly assistant?: ChatProvider;
  /** Why the database may not be written (`probeAccess`); absent when it may. */
  readonly readOnly?: string;
  /** The onboarding case installed with the database (`EPSQ_CASE`), if any. */
  readonly installedCase?: CaseInfo & { readonly steps: () => Promise<CaseStep[]> };
  /** Terrain reference layers (ADR-0021). */
  readonly terrains?: TerrainStore;
  /** Map layers, facade images and heights side by side (ADR-0022). */
  readonly mapLayers?: MapLayerStore;
}) {
  const app = new Hono();
  app.get("/health", (c) =>
    c.json({ status: "ok", version: deps.version, database: deps.store !== undefined }),
  );
  // Null where no case is installed: the editor then names none.
  app.get("/case", async (c) => {
    const installed = deps.installedCase;
    if (installed === undefined) return c.json(null);
    const { steps, ...info } = installed;
    return c.json({ ...info, steps: await steps() });
  });

  const tilesDir = deps.tilesDir;
  if (tilesDir !== undefined) {
    app.use(
      "/tiles/*",
      serveStatic({ root: tilesDir, rewriteRequestPath: (path) => path.replace(/^\/tiles/, "") }),
    );
  }
  app.get("/tiles/*", (c) =>
    c.json(
      {
        error:
          tilesDir === undefined
            ? "No context tiles are configured (EPSQ_TILES_DIR)."
            : "Tile not found.",
      },
      404,
    ),
  );

  if (deps.editing !== undefined) {
    routeEditing(app, deps.editing, deps.identify ?? (() => undefined), deps.readOnly);
  }
  if (deps.terrains !== undefined) {
    routeTerrains(app, deps.terrains, deps.identify ?? (() => undefined), deps.readOnly);
  }
  if (deps.mapLayers !== undefined) {
    routeMapLayers(app, deps.mapLayers, deps.identify ?? (() => undefined), deps.readOnly);
  }
  // Imports and the command bar write: not offered on a read-only database.
  const writable = deps.readOnly === undefined;
  const editing = writable ? deps.editing : undefined;

  const store = deps.store;
  if (store === undefined) return app;

  if (editing !== undefined) {
    routeImports(app, store, editing, deps.identify ?? (() => undefined), deps.newId ?? randomUUID);
  }
  const mcp = {
    version: deps.version,
    store,
    ...(deps.editing === undefined ? {} : { editing: deps.editing }),
    writable,
    identify: deps.identify ?? (() => undefined),
    newId: deps.newId ?? randomUUID,
  };
  routeMcp(app, mcp);

  // The command bar (ADR-0014): the MCP tools, minus map_import, which needs a file.
  const assistant = deps.assistant;
  app.get("/assistant", (c) =>
    c.json(
      assistant === undefined || editing === undefined
        ? { available: false }
        : { available: true, provider: assistant.provider, model: assistant.model },
    ),
  );
  if (assistant !== undefined && editing !== undefined) {
    const tools = toolsFor(mcp).filter((t) => t.name !== "map_import");
    app.post("/assistant", async (c) => {
      const person = mcp.identify(c.req.raw.headers);
      if (person === undefined) {
        return c.json({ error: "Sign in to edit: this request does not identify a person." }, 401);
      }
      const body: unknown = await c.req.json().catch(() => undefined);
      const instruction =
        typeof body === "object" &&
        body !== null &&
        "instruction" in body &&
        typeof body.instruction === "string"
          ? body.instruction.trim()
          : "";
      if (instruction === "") return c.json({ error: "Say what you want done." }, 400);
      const answer = await converse({
        provider: assistant,
        tools,
        instruction,
        person,
        headers: c.req.raw.headers,
      });
      return answer.ok ? c.json(answer) : c.json({ error: answer.error, steps: answer.steps }, 502);
    });
  }

  app.get("/registry/classes", (c) =>
    c.json(
      [...store.registry.classes.values()].map((def) => ({
        name: def.name,
        description: def.description,
        isAbstract: def.isAbstract,
        isTopLevel: def.isTopLevel,
        superclass: def.superclass,
        ade: def.ade,
      })),
    ),
  );

  // Properties the profile requires of the class are marked `required`.
  app.get("/registry/classes/:name/properties", (c) => {
    const name = c.req.param("name");
    const views = propertyViews(store.registry, name);
    if (views === undefined) return c.json({ error: "Unknown class." }, 404);
    const required = new Set(
      store.profile.required
        .filter((r) => isSubclass(store.registry, name, r.class))
        .flatMap((r) => r.properties),
    );
    return c.json(views.map((v) => (required.has(v.name) ? { ...v, required: true } : v)));
  });
  app.get("/registry/types", (c) => c.json(typeViews(store.registry)));
  app.get("/registry/codelists", (c) => c.json(codelistViews(store.registry)));

  app.get("/profile", (c) => c.json(store.profile));
  app.get("/completeness", async (c) => c.json(await store.completeness()));
  // The completeness of a selection: its objectids do not fit a URL.
  app.post("/completeness", async (c) => {
    const objectids = await selectionIds(c);
    return objectids === undefined
      ? invalidSelection(c)
      : c.json(await store.completeness(objectids));
  });

  app.get("/completeness/code-lists", async (c) => c.json(await store.outsideLists()));

  app.post("/features/extent", async (c) => {
    const objectids = await selectionIds(c);
    return objectids === undefined
      ? invalidSelection(c)
      : c.json((await store.extent(objectids)) ?? null);
  });

  app.get("/features/counts", async (c) => c.json(await store.countByClass()));

  app.get("/features", async (c) => {
    const className = c.req.query("class");
    const search = c.req.query("search")?.trim() || undefined;
    if (className === undefined ? search === undefined : !store.registry.classes.has(className)) {
      return c.json({ error: "Give `class`, a registered class name, or `search`, or both." }, 400);
    }
    const limit = clamp(Number(c.req.query("limit") ?? 50), 1, MAX_PAGE);
    const offset = Math.max(0, Number(c.req.query("offset") ?? 0) || 0);
    return c.json(await store.listFeatures({ className, search, limit, offset }));
  });

  // What a find condition can name for a class, read from the data (generic attributes too).
  app.get("/features/attributes", async (c) => {
    const className = c.req.query("class");
    if (className !== undefined && !store.registry.classes.has(className)) {
      return c.json({ error: "Query parameter `class` must be a registered class name." }, 400);
    }
    return c.json(await store.attributes(className));
  });

  // Reads with a body: a query with conditions and an area does not fit a URL well.
  app.post("/features/find", async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const parsed = parseFeatureQuery(body, store.registry);
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);
    const { limit, offset, all } = (body ?? {}) as Record<string, unknown>;
    // `all`: every match up to what one operation may edit, unnamed, to select them all.
    return c.json(
      await store.findFeatures(
        parsed.value,
        all === true
          ? { limit: MAX_OBJECTIDS, offset: 0, names: false }
          : {
              limit: clamp(Number(limit ?? 50) || 50, 1, MAX_PAGE),
              offset: Math.max(0, Number(offset ?? 0) || 0),
            },
      ),
    );
  });

  // Before /features/:id. Answers up to as many objectids as one operation may edit.
  app.get("/features/select", async (c) => {
    const className = c.req.query("class");
    if (className === undefined || !store.registry.classes.has(className)) {
      return c.json({ error: "Query parameter `class` must be a registered class name." }, 400);
    }
    const property = c.req.query("property");
    if (property !== undefined && !/^[^:\s]+:[^:\s]+$/.test(property)) {
      return c.json({ error: "Query parameter `property` must be a qualified name." }, 400);
    }
    const value = c.req.query("value");
    // `outside`: codes outside the list the profile binds to the property.
    const outside = c.req.query("outside") === undefined ? undefined : (property ?? "");
    const list = outside === undefined ? undefined : store.profile.codeLists[outside];
    if (outside !== undefined && list === undefined) {
      return c.json({ error: "The profile binds no code list to this `property`." }, 400);
    }
    return c.json(
      await store.selectFeatures({
        className,
        limit: MAX_OBJECTIDS,
        ...(property === undefined
          ? {}
          : {
              where: {
                property,
                ...(value === undefined ? {} : { value }),
                ...(list === undefined ? {} : { outside: list }),
              },
            }),
      }),
    );
  });

  app.get("/features/:id", async (c) => {
    const id = featureId(c.req.param("id"));
    if (id === undefined) return c.json({ error: "Invalid feature id." }, 400);
    const feature = await store.getFeature(id);
    return feature === undefined ? c.json({ error: "Feature not found." }, 404) : c.json(feature);
  });

  app.get("/features/:id/surfaces", async (c) => {
    const id = featureId(c.req.param("id"));
    if (id === undefined) return c.json({ error: "Invalid feature id." }, 400);
    const surfaces = await store.surfaces(id);
    return surfaces === undefined
      ? c.json({ error: "It is no longer current: select it again." }, 404)
      : c.json(surfaces);
  });

  app.get("/features/:id/shell", async (c) => {
    const id = featureId(c.req.param("id"));
    if (id === undefined) return c.json({ error: "Invalid feature id." }, 400);
    const shell = await store.shell(id);
    return shell === undefined
      ? c.json({ error: "It is no longer current: select it again." }, 404)
      : c.json(shell);
  });

  app.get("/features/:id/building-parts", async (c) => {
    const id = featureId(c.req.param("id"));
    if (id === undefined) return c.json({ error: "Invalid feature id." }, 400);
    return c.json(await store.buildingParts(id));
  });

  app.get("/geometry-check", async (c) => {
    const objectid = c.req.query("objectid");
    if (objectid === undefined || objectid === "") {
      return c.json({ error: "Query parameter `objectid` is required." }, 400);
    }
    const checked = await store.checkGeometry(objectid);
    return checked === undefined
      ? c.json({ error: "No current feature with this objectid." }, 404)
      : c.json(checked);
  });

  app.get("/meshes", async (c) => {
    const version = c.req.query("version");
    if (version !== undefined) {
      const id = featureId(version);
      const batch = id === undefined ? undefined : await store.versionMesh(id);
      if (batch === undefined) return c.json({ error: "No shape for this version." }, 404);
      return c.body(encodeMeshBatch(batch), 200, { "content-type": "application/octet-stream" });
    }
    const area = await meshArea(
      store,
      c.req.query("bbox"),
      c.req.query("near"),
      c.req.query("radius"),
    );
    if (area === undefined) {
      return c.json(
        {
          error:
            "Give either `bbox` (minX,minY,maxX,maxY in the database CRS) or `near` (x,y,z in EPSG:4978) with `radius` in metres.",
        },
        400,
      );
    }
    const limit = clamp(Number(c.req.query("limit") ?? 1000), 1, MAX_MESH_FEATURES);
    const bytes = encodeMeshBatch(await store.meshes(area, limit));
    return c.body(bytes, 200, { "content-type": "application/octet-stream" });
  });

  // Reads nothing but the CRS, so it needs no person; the editor draws with it.
  app.post("/transform", async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const { to, points } = (typeof body === "object" && body !== null ? body : {}) as {
      to?: unknown;
      points?: unknown;
    };
    const valid =
      (to === "ecef" || to === "database") &&
      Array.isArray(points) &&
      points.length <= MAX_TRANSFORM_POINTS &&
      points.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite));
    if (!valid) {
      return c.json(
        {
          error: `Send \`to\` ("ecef" or "database") and up to ${MAX_TRANSFORM_POINTS} \`points\` as [x, y, z].`,
        },
        400,
      );
    }
    const direction = to === "ecef" ? "to-ecef" : "to-database";
    // The EPSG code tells the editor which CRS the database points are in, to label them.
    return c.json({ points: await store.transform(points as Vec3[], direction), srid: store.srid });
  });

  return app;
}

const STATUSES: readonly ChangeSetStatus[] = ["draft", "validated", "committed", "rejected"];

/** The bounded list of objectids accepted by reads that work on a selection. */
async function selectionIds(c: Context): Promise<string[] | undefined> {
  const body: unknown = await c.req.json().catch(() => undefined);
  const objectids = (body as { objectids?: unknown } | undefined)?.objectids;
  return Array.isArray(objectids) &&
    objectids.length <= MAX_OBJECTIDS &&
    objectids.every((id) => typeof id === "string")
    ? objectids
    : undefined;
}

const invalidSelection = (c: Context) =>
  c.json(
    { error: `Body must be { objectids: string[] } with at most ${MAX_OBJECTIDS} items.` },
    400,
  );
const SOURCE_KINDS: readonly SourceKind[] = [
  "dataset",
  "survey",
  "import",
  "derived",
  "manual",
  "llm",
];

/**
 * Change sets, sources, findings and history. Every write needs an identified person and a
 * database that may be written (`readOnly` says why it may not).
 */
function routeEditing(
  app: Hono,
  editing: Editing,
  identify: (headers: Headers) => string | undefined,
  readOnly: string | undefined,
) {
  const answer = <T>(c: Context, outcome: Outcome<T>) =>
    outcome.ok
      ? c.json(outcome.value as object)
      : c.json({ error: outcome.error, details: outcome.details }, outcome.status);
  const unidentified = (c: Context) =>
    c.json({ error: "Sign in to edit: this request does not identify a person." }, 401);
  /** Runs `write` for the identified person with the parsed JSON body. */
  const write =
    <T>(work: (person: string, body: Record<string, unknown>, c: Context) => Promise<Outcome<T>>) =>
    async (c: Context) => {
      if (readOnly !== undefined) {
        return c.json({ error: `This database is open read-only: ${readOnly}.` }, 403);
      }
      const person = identify(c.req.raw.headers);
      if (person === undefined) return unidentified(c);
      const body: unknown = await c.req.json().catch(() => ({}));
      const record = typeof body === "object" && body !== null && !Array.isArray(body) ? body : {};
      return answer(c, await work(person, record as Record<string, unknown>, c));
    };
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const idOf = (c: Context) => c.req.param("id") ?? "";

  app.get("/me", (c) => {
    const person = identify(c.req.raw.headers);
    return c.json({
      person: person === undefined ? null : { name: person },
      ...(readOnly === undefined ? {} : { readOnly }),
    });
  });

  app.get("/sources", async (c) => answer(c, await editing.sources()));
  app.post(
    "/sources",
    write((person, body) => {
      const kind = body.kind as SourceKind;
      if (!SOURCE_KINDS.includes(kind)) {
        return Promise.resolve<Outcome<never>>({
          ok: false,
          status: 400,
          error: `kind must be one of ${SOURCE_KINDS.join(", ")}.`,
        });
      }
      const optionalText = (key: string) =>
        typeof body[key] === "string" && body[key] !== "" ? { [key]: body[key] } : {};
      const accuracy = body.accuracyMeters;
      return editing.createSource(person, {
        kind,
        title: text(body.title),
        ...optionalText("uri"),
        ...optionalText("license"),
        ...optionalText("crs"),
        ...optionalText("capturedAt"),
        ...(typeof accuracy === "number" && accuracy >= 0 ? { accuracyMeters: accuracy } : {}),
      });
    }),
  );

  app.get("/change-sets", async (c) => {
    const status = c.req.query("status") as ChangeSetStatus | undefined;
    if (status !== undefined && !STATUSES.includes(status)) {
      return c.json({ error: `status must be one of ${STATUSES.join(", ")}.` }, 400);
    }
    return answer(c, await editing.changeSets(status));
  });
  app.post(
    "/change-sets",
    write((person, body) => editing.create(person, text(body.intent))),
  );
  app.get("/change-sets/:id", async (c) => answer(c, await editing.changeSet(idOf(c))));
  app.get("/change-sets/:id/comparison", async (c) =>
    answer(c, await editing.comparison(idOf(c), identify(c.req.raw.headers))),
  );
  app.post(
    "/change-sets/:id/sources",
    write((person, body, c) => editing.addSource(person, idOf(c), text(body.sourceId))),
  );
  app.post(
    "/change-sets/:id/operations",
    write((person, body, c) => editing.append(person, idOf(c), text(body.name), body.params)),
  );
  app.post(
    "/change-sets/:id/validate",
    write((person, _, c) => editing.validate(person, idOf(c))),
  );
  app.post(
    "/change-sets/:id/commit",
    write((person, _, c) => editing.commit(person, idOf(c))),
  );
  app.post(
    "/change-sets/:id/reject",
    write((person, _, c) => editing.reject(person, idOf(c))),
  );
  app.post(
    "/findings/:id/waive",
    write((person, body, c) => editing.waive(person, idOf(c), text(body.reason))),
  );

  // W3C PROV-JSON of committed change sets (docs/architecture/data-reliability.md).
  app.get("/prov", async (c) => {
    const changeSetId = c.req.query("changeSet");
    const objectid = c.req.query("objectid");
    if ((changeSetId === undefined) === (objectid === undefined)) {
      return c.json({ error: "Give either `changeSet` (an id) or `objectid`." }, 400);
    }
    return answer(
      c,
      await editing.prov(
        changeSetId === undefined ? { objectid: objectid ?? "" } : { changeSetId },
      ),
    );
  });

  app.get("/history", async (c) => {
    const objectid = c.req.query("objectid");
    if (objectid === undefined || objectid === "") {
      return c.json({ error: "Query parameter `objectid` is required." }, 400);
    }
    return answer(c, await editing.history(objectid));
  });
}

/** Import packages: inspect one, or turn it into a draft change set (ADR-0008). */
function routeImports(
  app: Hono,
  store: ReadStore,
  editing: Editing,
  identify: (headers: Headers) => string | undefined,
  newId: () => string,
) {
  /** The uploaded package of a multipart form, or an answer saying what is wrong. */
  const upload = async (c: Context) => {
    const form = await c.req.formData().catch(() => undefined);
    const file = form?.get("package");
    if (!(file instanceof File))
      return {
        form,
        error: c.json({ error: "Send the package as the form field `package`." }, 400),
      };
    const read = readImportPackage(new Uint8Array(await file.arrayBuffer()), store.srid);
    if (!read.ok)
      return {
        form,
        error: c.json({ error: "This package cannot be imported.", details: read.problems }, 422),
      };
    return { form, pkg: read.value };
  };

  app.post("/imports/inspect", async (c) => {
    const { pkg, error } = await upload(c);
    if (pkg === undefined) return error;
    const { objects, ...rest } = pkg;
    return c.json({ ...rest, objects: proposeMapping(pkg, newId) });
  });

  app.post("/imports", async (c) => {
    const person = identify(c.req.raw.headers);
    if (person === undefined) {
      return c.json({ error: "Sign in to edit: this request does not identify a person." }, 401);
    }
    const { form, pkg, error } = await upload(c);
    if (pkg === undefined) return error;
    let mapping: unknown;
    try {
      mapping = JSON.parse(String(form?.get("mapping") ?? ""));
    } catch {
      return c.json({ error: "Send the mapping as JSON in the form field `mapping`." }, 400);
    }
    const parsed = parseMapping(mapping);
    if (typeof parsed === "string") return c.json({ error: parsed }, 400);
    const drafted = await draftImport(editing, {
      actor: person,
      person,
      pkg,
      mapping: parsed,
      intent: String(form?.get("intent") ?? ""),
    });
    return drafted.ok
      ? c.json(drafted.value)
      : c.json({ error: drafted.error, details: drafted.details }, drafted.status);
  });

  /** The uploaded GeoJSON of a form, its footprints placed in the database CRS, or an answer. */
  const footprintsOf = async (c: Context) => {
    const form = await c.req.formData().catch(() => undefined);
    const upload = form?.get("file");
    if (!(upload instanceof File)) {
      return { error: c.json({ error: "Send the GeoJSON file as the form field `file`." }, 400) };
    }
    const read = await openFootprints(store, new Uint8Array(await upload.arrayBuffer()));
    if (!read.ok) {
      return { error: c.json({ error: read.error, details: read.details }, 422) };
    }
    return { form, name: upload.name, ...read.value };
  };

  app.post("/imports/footprints/inspect", async (c) => {
    const read = await footprintsOf(c);
    if (read.error !== undefined) return read.error;
    const { file, placed, skipped } = read;
    const ground = placed.every((p) => p.source.ground !== undefined)
      ? undefined
      : await suggestGround(store, placed);
    return c.json({
      name: read.name,
      crs: `EPSG:${file.srid}`,
      checksum: file.checksum,
      footprints: placed.map(({ source, footprint }) => ({
        index: source.index,
        label: source.label,
        area: footprint.area,
        numbers: source.numbers,
        ...(source.ground === undefined ? {} : { ground: source.ground }),
      })),
      skipped,
      ...(ground === undefined ? {} : { ground }),
    });
  });

  app.post("/imports/footprints", async (c) => {
    const person = identify(c.req.raw.headers);
    if (person === undefined) {
      return c.json({ error: "Sign in to edit: this request does not identify a person." }, 401);
    }
    const read = await footprintsOf(c);
    if (read.error !== undefined) return read.error;
    let mapping: unknown;
    try {
      mapping = JSON.parse(String(read.form?.get("mapping") ?? ""));
    } catch {
      return c.json({ error: "Send the mapping as JSON in the form field `mapping`." }, 400);
    }
    const parsed = parseFootprintMapping(mapping);
    if (typeof parsed === "string") return c.json({ error: parsed }, 400);
    const drafted = await draftFootprints(editing, {
      registry: store.registry,
      actor: person,
      person,
      file: read.file,
      fileName: read.name,
      placed: read.placed,
      mapping: parsed,
      intent: String(read.form?.get("intent") ?? ""),
      newId,
    });
    return drafted.ok
      ? c.json(drafted.value)
      : c.json({ error: drafted.error, details: drafted.details }, drafted.status);
  });
}

/** The requested area in the database CRS, or undefined when the query is malformed. */
async function meshArea(
  store: ReadStore,
  bbox: string | undefined,
  near: string | undefined,
  radius: string | undefined,
): Promise<BBox | undefined> {
  if (bbox !== undefined) {
    const [minX, minY, maxX, maxY, ...rest] = numbers(bbox);
    if (minX === undefined || minY === undefined || maxX === undefined || maxY === undefined) {
      return undefined;
    }
    if (rest.length > 0 || minX >= maxX || minY >= maxY) return undefined;
    return [minX, minY, maxX, maxY];
  }
  const [x, y, z, ...rest] = numbers(near ?? "");
  const r = Number(radius);
  if (x === undefined || y === undefined || z === undefined || rest.length > 0) return undefined;
  if (!Number.isFinite(r) || r <= 0 || r > MAX_RADIUS) return undefined;
  return store.bboxAround([x, y, z], r);
}

/** Comma-separated finite numbers; any other token makes the list empty. */
function numbers(text: string): number[] {
  const values = text.split(",").map((t) => (t.trim() === "" ? Number.NaN : Number(t)));
  return values.every(Number.isFinite) ? values : [];
}

const clamp = (value: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, Math.trunc(value))) : min;

/** A feature row id from a route or query, or undefined when it is not one. */
function featureId(value: string): number | undefined {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}
