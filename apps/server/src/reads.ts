/**
 * Reads of the model, open to anyone: the registry, the profile and completeness, features,
 * their shapes and meshes, and points between the database CRS and Earth-centred coordinates.
 */
import {
  type ClassChangeSource,
  type ClassCount,
  classChange,
  classChoices,
  constructionParts,
  type FeatureDetail,
  type FeatureGrouping,
  type FeatureQuery,
  type FeatureSummary,
  MAX_OBJECTIDS,
  parseFeatureQuery,
  type Result,
  type StoredTexture,
} from "@epsq/core";
import type {
  AttributeInUse,
  CodeListCount,
  ContainedSurface,
  CrsParts,
  FeatureExtent,
  FeatureGroups,
  FeatureRow,
  ReadLimits,
  ReadRows,
  RequirementCount,
  SelectionQuery,
} from "@epsq/db";
import {
  type BuildingPartsSource,
  encodeMeshBatch,
  type MeshBatch,
  type Shell3,
  type Vec2,
  type Vec3,
} from "@epsq/geometry";
import { codelistViews, propertyViews, type Registry, typeViews } from "@epsq/schema";
import { type GeometryCheck, type Profile, requiredOf } from "@epsq/validation";
import type { Context, Hono } from "hono";

type BBox = readonly [number, number, number, number];

/** What the API needs from the database; injected so routes are testable without one. */
export interface ReadStore {
  readonly registry: Registry;
  /** The database CRS's EPSG code. */
  readonly srid: number;
  /** Why shapes cannot be measured in the database CRS; absent when they can. */
  readonly measureRefusal?: string;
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
  /** What a current feature holds, for the class change; undefined if not current. */
  classChangeSource(id: number): Promise<ClassChangeSource | undefined>;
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
  /** The features a query finds, in groups, the largest `limit` of them. */
  aggregate(
    query: FeatureQuery,
    grouping: FeatureGrouping & { readonly limit: number },
  ): Promise<FeatureGroups>;
  /** The first `limit` features a query finds, with the values of `properties`. */
  featureTable(
    query: FeatureQuery,
    options: { properties: readonly string[]; extent: boolean; limit: number },
  ): Promise<{ rows: readonly FeatureRow[]; more?: true }>;
  /** One SELECT run so that it can only read (ADR-0036); PostgreSQL's refusal as the error. */
  readOnlySql(text: string, limits: ReadLimits): Promise<Result<ReadRows, string>>;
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
  /** The textures on a feature and on everything in the same top-level feature (ADR-0025). */
  texturesOf(objectid: string): Promise<StoredTexture[]>;
  transform(points: readonly Vec3[], direction: "to-ecef" | "to-database"): Promise<Vec3[]>;
  /** Plan points from EPSG:`srid` into the database CRS; undefined for an unknown CRS. */
  reproject(points: readonly Vec2[], srid: number): Promise<Vec2[] | undefined>;
  /** The plan and height codes of an EPSG code, as PostGIS puts a compound CRS together. */
  crsParts(srid: number): Promise<CrsParts>;
  /** Which of these objectids a current feature has. */
  currentAmong(objectids: readonly string[]): Promise<string[]>;
  /** The likely ground height in a plan box of the database CRS, from the features there. */
  groundIn(box: BBox): Promise<number | undefined>;
}

const MAX_PAGE = 200;
const MAX_MESH_FEATURES = 10_000;
const MAX_RADIUS = 5_000;
/** Enough for a few dozen buildings being drawn at once. */
const MAX_TRANSFORM_POINTS = 20_000;

/** The registry's classes, types and code lists, and the profile with the model's completeness. */
export function routeRegistry(app: Hono, store: ReadStore) {
  app.get("/registry/classes", (c) =>
    c.json(
      [...store.registry.classes.values()].map((def) => ({
        name: def.name,
        description: def.description,
        isAbstract: def.isAbstract,
        isTopLevel: def.isTopLevel,
        superclass: def.superclass,
        ade: def.ade,
        // The class of the parts the part tool adds to it (ADR-0027).
        part: constructionParts(store.registry, def.name)?.part,
        // The classes a feature of it can take with the class change (ADR-0028).
        becomes: classChoices(store.registry, def.name),
      })),
    ),
  );

  // Properties the profile requires of the class are marked `required`.
  app.get("/registry/classes/:name/properties", (c) => {
    const name = c.req.param("name");
    const views = propertyViews(store.registry, name);
    if (views === undefined) return c.json({ error: "Unknown class." }, 404);
    const required = requiredOf(store.profile, store.registry, name);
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
}

/** Features: found, listed, selected, read one by one, checked and drawn. */
export function routeFeatures(app: Hono, store: ReadStore) {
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

  // The classes a construction can take, each with what it drops or why it cannot (ADR-0028).
  app.get("/features/:id/class-change", async (c) => {
    const id = featureId(c.req.param("id"));
    if (id === undefined) return c.json({ error: "Invalid feature id." }, 400);
    const source = await store.classChangeSource(id);
    if (source === undefined)
      return c.json({ error: "It is no longer current: select it again." }, 404);
    const choices = classChoices(store.registry, source.className).map((className) => {
      const change = classChange(store.registry, source, className);
      return change.ok
        ? { className, dropped: change.value.dropped }
        : { className, refusal: change.error };
    });
    return c.json({ objectid: source.objectid, className: source.className, choices });
  });

  app.get("/geometry-check", async (c) => {
    const objectid = c.req.query("objectid");
    if (objectid === undefined || objectid === "") {
      return c.json({ error: "Query parameter `objectid` is required." }, 400);
    }
    if (store.measureRefusal !== undefined) {
      return c.json({ error: `The geometry cannot be checked: ${store.measureRefusal}.` }, 409);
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
}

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
