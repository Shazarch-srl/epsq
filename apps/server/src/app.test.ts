import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type FeatureDetail, MAX_OBJECTIDS } from "@epsq/core";
import { buildMeshBatch, decodeMeshBatch } from "@epsq/geometry";
import { createRegistry, type Registry } from "@epsq/schema";
import { NO_PROFILE } from "@epsq/validation";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import type { Editing } from "./editing.ts";
import type { ReadStore } from "./reads.ts";

const build = createRegistry({
  classes: [
    {
      name: "x:Thing",
      isAbstract: false,
      isTopLevel: true,
      properties: [
        { name: "size", namespace: "x" },
        { name: "colour", namespace: "x" },
      ],
    },
  ],
});
if (!build.ok) throw new Error("fixture registry");
const registry: Registry = build.registry;

const thing: FeatureDetail = {
  id: 7,
  objectid: "T7",
  className: "x:Thing",
  ancestors: [],
  provenance: {},
  properties: [],
};

const calls: unknown[] = [];
const wall = {
  objectid: "W1",
  className: "con:WallSurface",
  rings: [
    [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 3],
      [0, 0, 0],
    ] as [number, number, number][],
  ],
};
const store: ReadStore = {
  registry,
  srid: 25833,
  profile: {
    ...NO_PROFILE,
    id: "p",
    version: 1,
    title: "P",
    required: [{ class: "x:Thing", properties: ["x:size"] }],
    codeLists: { "x:colour": "https://example.org/colours.xml" },
  },
  outsideLists: async () => [
    {
      className: "x:Thing",
      property: "x:colour",
      list: "https://example.org/colours.xml",
      features: 3,
      outside: 1,
    },
  ],
  completeness: async (objectids?: readonly string[]) => [
    {
      className: "x:Thing",
      property: "x:size",
      features: objectids?.length ?? 3,
      missing: 1,
    },
  ],
  countByClass: async () => [{ className: "x:Thing", count: 1 }],
  listFeatures: async (query) => {
    calls.push(query);
    return [thing];
  },
  getFeature: async (id) => (id === 7 ? thing : undefined),
  surfaces: async (id) => (id === 7 ? [wall] : undefined),
  shell: async () => undefined,
  texturesOf: async () => [],
  buildingParts: async () => ({ ok: false, problem: "Choose a building." }),
  classChangeSource: async () => undefined,
  selectFeatures: async (query) => {
    calls.push(query);
    return { total: 1, objectids: ["T7"] };
  },
  aggregate: async () => ({ features: 0, groups: [] }),
  featureTable: async () => ({ rows: [] }),
  readOnlySql: async () => ({ ok: true, value: { columns: [], rows: [] } }),
  attributes: async (className) => ({
    attributes: [
      { property: "x:size", features: 3, numeric: true, ...(className ? {} : { values: ["1"] }) },
    ],
    ...(className ? {} : { sample: 20 }),
  }),
  findFeatures: async (query, page) => {
    calls.push({ query, page });
    return { total: 1, features: [thing] };
  },
  meshes: async (bbox, limit) => {
    calls.push({ bbox, limit });
    return buildMeshBatch([0, 0, 0], [{ id: 7, objectid: "T7", className: "x:Building" }], []);
  },
  versionMesh: async (id) =>
    id === 6
      ? buildMeshBatch([0, 0, 0], [{ id: 6, objectid: "T7", className: "x:Building" }], [])
      : undefined,
  checkGeometry: async (objectid) =>
    objectid === "T7" ? { polygons: 12, findings: [] } : undefined,
  extent: async (objectids) => {
    calls.push(objectids);
    return objectids.includes("T7")
      ? { bbox: [1, 2, 3, 4], corners: [[6_378_137, 1, 2]] }
      : undefined;
  },
  bboxAround: async ([x, y], radius) => [x - radius, y - radius, x + radius, y + radius],
  transform: async (points, direction) =>
    points.map(([x, y, z]) => (direction === "to-ecef" ? [x + 1, y, z] : [x - 1, y, z])),
  // Degrees become metres around a false origin; only WGS 84 is known.
  reproject: async (points, srid) =>
    srid === 4326 ? points.map(([x, y]) => [x * 1000, y * 1000]) : undefined,
  groundIn: async () => 34.5,
  crsParts: async (srid) => ({ plan: srid }),
  currentAmong: async () => [],
};
const app = createApp({ version: "test", store });

describe("GET /health", () => {
  it("reports status, version and whether a database is attached", async () => {
    const response = await createApp({ version: "test" }).request("/health");
    expect(await response.json()).toEqual({ status: "ok", version: "test", database: false });
  });
});

describe("GET /case", () => {
  it("names the installed case and its steps, and nothing where none is installed", async () => {
    const installedCase = {
      title: "The case",
      summary: "Bring it up to date.",
      tutorial: "docs/tutorial/case.md",
      steps: async () => [{ step: "Loaded", done: true }],
    };
    const withCase = createApp({ version: "test", installedCase });
    expect(await (await withCase.request("/case")).json()).toEqual({
      title: "The case",
      summary: "Bring it up to date.",
      tutorial: "docs/tutorial/case.md",
      steps: [{ step: "Loaded", done: true }],
    });
    expect(await (await createApp({ version: "test" }).request("/case")).json()).toBeNull();
  });

  it("serves the case's guide, and nothing beside its folder", async () => {
    const folder = await mkdtemp(join(tmpdir(), "epsq-case-"));
    try {
      await mkdir(join(folder, "guide"));
      await writeFile(join(folder, "guide", "index.html"), "<h1>The case</h1>");
      await writeFile(join(folder, "check.sql"), "select 1");
      const withGuide = createApp({
        version: "test",
        installedCase: {
          title: "The case",
          summary: "Bring it up to date.",
          tutorial: "docs/tutorial/case.md",
          guide: "index.html",
          guideDir: join(folder, "guide"),
          steps: async () => [],
        },
      });
      expect(await (await withGuide.request("/case/guide/index.html")).text()).toContain(
        "The case",
      );
      expect((await withGuide.request("/case/guide/../check.sql")).status).toBe(404);
      expect((await withGuide.request("/case/guide/..%2Fcheck.sql")).status).toBe(404);
      expect(await (await withGuide.request("/case")).json()).not.toHaveProperty("guideDir");
    } finally {
      await rm(folder, { recursive: true });
    }
  });
});

describe("GET /profile and /completeness", () => {
  it("serves the project's profile and how complete the model is", async () => {
    expect(await (await app.request("/profile")).json()).toMatchObject({ id: "p", version: 1 });
    expect(await (await app.request("/completeness")).json()).toEqual([
      { className: "x:Thing", property: "x:size", features: 3, missing: 1 },
    ]);
  });

  it("counts the features of a selection, and refuses a body that is not one", async () => {
    const post = (body: unknown) =>
      app.request("/completeness", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    expect(await (await post({ objectids: ["a", "b"] })).json()).toEqual([
      { className: "x:Thing", property: "x:size", features: 2, missing: 1 },
    ]);
    expect((await post({ objectids: "a" })).status).toBe(400);
    expect((await post({ objectids: [1] })).status).toBe(400);
    const tooMany = Array.from({ length: MAX_OBJECTIDS + 1 }, (_, i) => `f${i}`);
    expect((await post({ objectids: tooMany })).status).toBe(400);
  });
});

describe("GET /registry", () => {
  it("serves the properties of a class, data types and codelists", async () => {
    const views = (await (await app.request("/registry/classes/x:Thing/properties")).json()) as {
      readonly required?: true;
    }[];
    expect(views).toMatchObject([{ name: "x:size", required: true }, { name: "x:colour" }]);
    expect(views[1]?.required).toBeUndefined();
    expect((await app.request("/registry/classes/x:Nope/properties")).status).toBe(404);
    expect(await (await app.request("/registry/types")).json()).toEqual([]);
    expect(await (await app.request("/registry/codelists")).json()).toEqual([]);
  });
});

describe("GET /features", () => {
  it("rejects classes that are not in the registry", async () => {
    expect((await app.request("/features?class=x:Nope")).status).toBe(400);
  });

  it("clamps paging parameters", async () => {
    await app.request("/features?class=x:Thing&limit=5000&offset=-3");
    expect(calls.at(-1)).toEqual({
      className: "x:Thing",
      search: undefined,
      limit: 200,
      offset: 0,
    });
  });

  it("searches every class by name or objectid, and needs a class or a search", async () => {
    await app.request("/features?search=%20viadukt%20");
    expect(calls.at(-1)).toEqual({
      className: undefined,
      search: "viadukt",
      limit: 50,
      offset: 0,
    });
    expect((await app.request("/features")).status).toBe(400);
    expect((await app.request("/features?search=%20")).status).toBe(400);
  });
});

describe("POST /features/find", () => {
  const find = (body: unknown) =>
    app.request("/features/find", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("passes a checked query and a bounded page to the store", async () => {
    const where = [{ property: "x:size", op: ">=", value: "3" }];
    const response = await find({ className: "x:Thing", where, limit: 9999, offset: -5 });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ total: 1, features: [{ objectid: "T7" }] });
    expect(calls.at(-1)).toEqual({
      query: { className: "x:Thing", where },
      page: { limit: 200, offset: 0 },
    });
  });

  it("answers every match unnamed, up to one operation's objectids, to select them all", async () => {
    await find({ text: "T", all: true, limit: 5 });
    expect(calls.at(-1)).toEqual({
      query: { text: "T" },
      page: { limit: MAX_OBJECTIDS, offset: 0, names: false },
    });
  });

  it("says what is wrong with a query", async () => {
    const response = await find({ className: "x:Nope" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "className must be a registered class name, e.g. bldg:Building.",
    });
    expect((await find("everything")).status).toBe(400);
  });
});

describe("GET /features/attributes", () => {
  it("answers the attributes of a class, or of every top-level class", async () => {
    const ofClass = await app.request("/features/attributes?class=x:Thing");
    expect(await ofClass.json()).toEqual({
      attributes: [{ property: "x:size", features: 3, numeric: true }],
    });
    const all = await (await app.request("/features/attributes")).json();
    expect(all).toEqual({
      attributes: [{ property: "x:size", features: 3, numeric: true, values: ["1"] }],
      sample: 20,
    });
    expect((await app.request("/features/attributes?class=x:Nope")).status).toBe(400);
  });
});

describe("GET /features/select", () => {
  it("passes the class and an optional property filter to the store", async () => {
    const answer = await app.request("/features/select?class=x:Thing");
    expect(await answer.json()).toEqual({ total: 1, objectids: ["T7"] });
    expect(calls.at(-1)).toEqual({ className: "x:Thing", limit: 10_000 });

    await app.request("/features/select?class=x:Thing&property=x:colour&value=red");
    expect(calls.at(-1)).toMatchObject({ where: { property: "x:colour", value: "red" } });
    await app.request("/features/select?class=x:Thing&property=x:colour");
    expect(calls.at(-1)).toMatchObject({ where: { property: "x:colour" } });
  });

  it("selects codes outside the list the profile binds, and only for a bound property", async () => {
    await app.request("/features/select?class=x:Thing&property=x:colour&outside");
    expect(calls.at(-1)).toMatchObject({
      where: { property: "x:colour", outside: "https://example.org/colours.xml" },
    });
    expect(
      (await app.request("/features/select?class=x:Thing&property=x:size&outside")).status,
    ).toBe(400);
    expect((await app.request("/features/select?class=x:Thing&outside")).status).toBe(400);
  });

  it("counts codes outside their lists", async () => {
    const answer = await app.request("/completeness/code-lists");
    expect(await answer.json()).toMatchObject([{ property: "x:colour", outside: 1 }]);
  });

  it("rejects unknown classes and unqualified properties", async () => {
    expect((await app.request("/features/select?class=x:Nope")).status).toBe(400);
    expect((await app.request("/features/select?class=x:Thing&property=colour")).status).toBe(400);
  });
});

describe("GET /features/:id", () => {
  it("returns the feature or 404", async () => {
    expect(await (await app.request("/features/7")).json()).toEqual(thing);
    expect((await app.request("/features/8")).status).toBe(404);
    expect((await app.request("/features/abc")).status).toBe(400);
  });
});

describe("POST /features/extent", () => {
  const post = (body: unknown) =>
    app.request("/features/extent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("locates the selected features in the database and scene coordinate systems", async () => {
    const response = await post({ objectids: ["T7", "T8"] });
    expect(await response.json()).toEqual({
      bbox: [1, 2, 3, 4],
      corners: [[6_378_137, 1, 2]],
    });
    expect(calls.at(-1)).toEqual(["T7", "T8"]);
  });

  it("answers null for selections without an extent and rejects malformed selections", async () => {
    expect(await (await post({ objectids: [] })).json()).toBeNull();
    expect((await post({ objectids: [7] })).status).toBe(400);
  });
});
describe("GET /features/:id/surfaces", () => {
  it("returns the surfaces of a current feature, or 404", async () => {
    expect(await (await app.request("/features/7/surfaces")).json()).toEqual([wall]);
    expect((await app.request("/features/8/surfaces")).status).toBe(404);
    expect((await app.request("/features/x/surfaces")).status).toBe(400);
  });
});

describe("GET /meshes", () => {
  it("returns a binary mesh batch for a valid bbox", async () => {
    const response = await app.request("/meshes?bbox=0,0,10,10&limit=99999");
    expect(response.headers.get("content-type")).toBe("application/octet-stream");
    expect(decodeMeshBatch(await response.arrayBuffer()).features).toEqual([
      { id: 7, objectid: "T7", className: "x:Building" },
    ]);
    expect(calls.at(-1)).toEqual({ bbox: [0, 0, 10, 10], limit: 10_000 });
  });

  it("rejects malformed or empty boxes", async () => {
    for (const bbox of ["", "1,2,3", "0,0,a,1", "5,0,1,1", "0,0,1,1,1", "0,,1,1"]) {
      expect((await app.request(`/meshes?bbox=${bbox}`)).status).toBe(400);
    }
  });

  it("loads the area around an Earth-centred point", async () => {
    expect((await app.request("/meshes?near=100,200,300&radius=50")).status).toBe(200);
    expect(calls.at(-1)).toEqual({ bbox: [50, 150, 150, 250], limit: 1000 });
  });

  it("returns one version's shape, earlier ones included, by FEATURE row id", async () => {
    const response = await app.request("/meshes?version=6");
    expect(decodeMeshBatch(await response.arrayBuffer()).features).toEqual([
      { id: 6, objectid: "T7", className: "x:Building" },
    ]);
    for (const version of ["5", "0", "x", "1.5"]) {
      expect((await app.request(`/meshes?version=${version}`)).status).toBe(404);
    }
  });

  it("checks a current feature's stored geometry by objectid", async () => {
    const response = await app.request("/geometry-check?objectid=T7");
    expect(await response.json()).toEqual({ polygons: 12, findings: [] });
    expect((await app.request("/geometry-check?objectid=gone")).status).toBe(404);
    expect((await app.request("/geometry-check")).status).toBe(400);
  });

  it("refuses to check geometry in a CRS it cannot measure in metres, saying why", async () => {
    const geographic = createApp({
      version: "test",
      store: { ...store, measureRefusal: "the database CRS, EPSG:6697, is geographic" },
    });
    const response = await geographic.request("/geometry-check?objectid=T7");
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "The geometry cannot be checked: the database CRS, EPSG:6697, is geographic.",
    });
  });

  it("rejects a point without a sensible radius", async () => {
    for (const query of [
      "near=1,2,3",
      "near=1,2&radius=5",
      "near=1,2,3&radius=0",
      "near=1,2,3&radius=99999",
    ]) {
      expect((await app.request(`/meshes?${query}`)).status).toBe(400);
    }
  });
});

describe("GET /tiles/*", () => {
  it("says when no context tiles are configured", async () => {
    const response = await app.request("/tiles/tileset.json");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "No context tiles are configured (EPSQ_TILES_DIR).",
    });
  });

  it("serves files from the tiles directory and nothing outside it", async () => {
    const tilesDir = await mkdtemp(join(tmpdir(), "epsq-tiles-"));
    await writeFile(join(tilesDir, "tileset.json"), '{"asset":{"version":"1.1"}}');
    const withTiles = createApp({ version: "test", store, tilesDir });
    const response = await withTiles.request("/tiles/tileset.json");
    expect(await response.json()).toEqual({ asset: { version: "1.1" } });
    expect((await withTiles.request("/tiles/missing.glb")).status).toBe(404);
    expect((await withTiles.request("/tiles/../package.json")).status).toBe(404);
    expect((await withTiles.request("/tiles/%2e%2e/package.json")).status).toBe(404);
  });
});

describe("editing routes", () => {
  const received: unknown[] = [];
  const answer = (...args: unknown[]) => {
    received.push(args);
    return Promise.resolve({ ok: true as const, value: { args } });
  };
  const editing = new Proxy({} as Editing, { get: () => answer });
  const withPerson = createApp({ version: "test", editing, person: "Ada" });
  const anonymous = createApp({ version: "test", editing });
  const post = (target: ReturnType<typeof createApp>, path: string, body: unknown) =>
    target.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("says who is editing, if anyone", async () => {
    expect(await (await withPerson.request("/me")).json()).toEqual({ person: { name: "Ada" } });
    expect(await (await anonymous.request("/me")).json()).toEqual({ person: null });
  });

  it("refuses every write without an identified person", async () => {
    for (const path of [
      "/sources",
      "/change-sets",
      "/change-sets/x/sources",
      "/change-sets/x/operations",
      "/change-sets/x/validate",
      "/change-sets/x/commit",
      "/change-sets/x/reject",
      "/change-sets/x/waive",
    ]) {
      expect((await post(anonymous, path, {})).status).toBe(401);
    }
  });

  it("refuses every write on a read-only database and says why, also to a person", async () => {
    const readOnly = createApp({
      version: "test",
      store,
      editing,
      person: "Ada",
      readOnly: "the database role reader may not write citydb.feature",
    });
    expect(await (await readOnly.request("/me")).json()).toEqual({
      person: { name: "Ada" },
      readOnly: "the database role reader may not write citydb.feature",
    });
    const before = received.length;
    for (const path of ["/sources", "/change-sets", "/change-sets/x/commit", "/imports"]) {
      const response = await post(readOnly, path, {});
      expect(response.status, path).toBe(path === "/imports" ? 404 : 403);
    }
    expect(received.length).toBe(before);
    const refused = await post(readOnly, "/change-sets", {});
    expect(await refused.json()).toEqual({
      error:
        "This database is open read-only: the database role reader may not write citydb.feature.",
    });
    expect((await readOnly.request("/history?objectid=b1")).status).toBe(200);
  });

  it("lets anyone read change sets, sources and history", async () => {
    expect((await anonymous.request("/change-sets")).status).toBe(200);
    expect((await anonymous.request("/sources")).status).toBe(200);
    expect((await anonymous.request("/history?objectid=b1")).status).toBe(200);
  });

  it("passes the person and the request's values to the editing service", async () => {
    await post(withPerson, "/change-sets/cs1/operations", {
      name: "set-property",
      params: { a: 1 },
    });
    expect(received.at(-1)).toEqual(["Ada", "cs1", "set-property", { a: 1 }]);
    await post(withPerson, "/sources", {
      kind: "survey",
      title: "Visit",
      accuracyMeters: -1,
      uri: "",
    });
    expect(received.at(-1)).toEqual(["Ada", { kind: "survey", title: "Visit" }]);
  });

  it("checks query and body values before calling the service", async () => {
    expect((await post(withPerson, "/sources", { kind: "rumour", title: "x" })).status).toBe(400);
    expect((await withPerson.request("/change-sets?status=open")).status).toBe(400);
    expect((await withPerson.request("/history")).status).toBe(400);
  });
});

describe("POST /transform", () => {
  const post = (body: unknown) =>
    app.request("/transform", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("transforms points either way, in order, naming the database CRS", async () => {
    const response = await post({
      to: "ecef",
      points: [
        [1, 2, 3],
        [4, 5, 6],
      ],
    });
    expect(await response.json()).toEqual({
      points: [
        [2, 2, 3],
        [5, 5, 6],
      ],
      srid: 25833,
    });
    const back = await post({ to: "database", points: [[2, 2, 3]] });
    expect(await back.json()).toEqual({ points: [[1, 2, 3]], srid: 25833 });
  });

  it.each([
    { to: "wgs84", points: [] },
    { to: "ecef", points: [[1, 2]] },
    { to: "ecef", points: [[1, 2, "3"]] },
    { to: "ecef" },
  ])("refuses %j", async (body) => {
    expect((await post(body)).status).toBe(400);
  });
});

describe("POST /imports/footprints/inspect", () => {
  // Inspecting writes nothing; the editing service only has to be there.
  const withImports = createApp({ version: "test", store, editing: {} as Editing });
  const upload = (geojson: unknown) => {
    const body = new FormData();
    body.set("file", new File([JSON.stringify(geojson)], "blocks.geojson"));
    return withImports.request("/imports/footprints/inspect", { method: "POST", body });
  };
  const polygon = (x: number, size: number, extra: object = {}) => ({
    type: "Feature",
    properties: { height: 12, ...extra },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [x, 0],
          [x + size, 0],
          [x + size, size],
          [x, size],
          [x, 0],
        ],
      ],
    },
  });

  it("places the footprints in the database CRS and suggests the ground", async () => {
    const res = await upload({
      type: "FeatureCollection",
      features: [polygon(0, 0.01, { name: "A" }), polygon(1, 0.0001), { type: "Feature" }],
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      crs: string;
      name: string;
      ground: number;
      footprints: { index: number; label: string; area: number; numbers: object }[];
      skipped: { index: number; problem: string }[];
    };
    expect(body).toMatchObject({ crs: "EPSG:4326", name: "blocks.geojson", ground: 34.5 });
    expect(body.footprints).toEqual([
      { index: 0, label: "A", area: expect.closeTo(100, 6), numbers: { height: 12 } },
    ]);
    // 0.1 m square once reprojected: too small; the third feature has no geometry.
    expect(body.skipped.map((s) => s.index)).toEqual([1, 2]);
  });

  it("refuses a file in a CRS the database does not know", async () => {
    const res = await upload({
      type: "FeatureCollection",
      crs: { type: "name", properties: { name: "EPSG:31468" } },
      features: [polygon(0, 10)],
    });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "EPSG:31468 is not a CRS this database knows." });
  });

  it("refuses what is not GeoJSON, saying why", async () => {
    const res = await upload([1, 2]);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ details: [expect.stringContaining("GeoJSON")] });
  });

  it("needs a person to import", async () => {
    const res = await withImports.request("/imports/footprints", {
      method: "POST",
      body: new FormData(),
    });
    expect(res.status).toBe(401);
  });
});
