/**
 * The Berlin Mitte case (cases/berlin-mitte, docs/tutorial/berlin-mitte.md) done through the API
 * against the dev 3DCityDB, as a trainee does it in the editor; the case's own check says every
 * step is done. Keeps the case working as EPSq changes. Rolled back afterwards. Needs the Berlin
 * tile in the dev database; skipped without it. Run with `pnpm test:db`.
 */

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { OPENINGS, ROOF_CORRECTION } from "@epsq/core";
import {
  addFacadeImage,
  addTerrain,
  containedSurfaces,
  featureShell,
  findFeatures,
  type GroundReading,
  groundAlongOutline,
  groundIn,
  knownSrid,
  listTerrains,
  loadRegistry,
  readGeometryTree,
  reprojectPlan,
  retireTerrain,
  transformBetween,
} from "@epsq/db";
import {
  buildBuilding,
  correctRoof,
  fitImageMap,
  type Opening,
  offPlane,
  onPlane,
  planeFrameOf,
  readGeoTiff,
  readPart,
  rectificationOf,
  rectifiedCorners,
  shapeOpenings,
  toFootprint,
  type Vec2,
  type Vec3,
} from "@epsq/geometry";
import {
  checkGeometry,
  type GeometryCheck,
  joinGround,
  type Profile,
  parseProfile,
} from "@epsq/validation";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { openDraft, parseDraft } from "./case.ts";
import { createEditing } from "./editing.ts";
import { missingOf } from "./missing.ts";
import type { ReadStore } from "./reads.ts";
import type { TerrainStore } from "./terrains.ts";
import { savepointTransact } from "./transaction.ts";

const configured = process.env.PGHOST !== undefined;
const CASE = new URL("../../../cases/berlin-mitte/", import.meta.url);
const PART = "DEBE3DHRvSUoxIfN";
const COURT = "DEBE01YYK000019h";
/** The court's part whose solid the tile leaves with a gap (the tutorial's step 1). */
const GAPPED = "DEBE3DhP1MBX8AsD";
/** The part's gable end on the courtyard, where the survey taped a door and a window. */
const GABLE_END = "ID_7ff3fc9d-d361-415e-a6dc-c3b773a532bf";
/**
 * Five points of the survey's photo of the gable end (survey-2026/gable-end.jpg) and where they
 * are on the wall, as the trainee matches them: the wall's base corners and left eaves, the
 * door's bottom left corner and the window's top right one.
 */
const PHOTO_POINTS: readonly { readonly image: Vec2; readonly at: Vec3 }[] = [
  { image: [196, 1639], at: [392409.543, 5819972.412, 35.306] },
  { image: [960, 1648], at: [392404.881, 5819978.035, 35.306] },
  { image: [403, 260], at: [392409.543, 5819972.412, 57.9465] },
  { image: [347, 1641], at: [392408.5856, 5819973.5667, 35.306] },
  { image: [496, 1095], at: [392407.8197, 5819974.4905, 40.706] },
];

/**
 * The annex as the survey's tape gives it (survey-2026/README.md) and the editor draws it: a
 * guide 5.7 m off the courtyard's south facade, one 22.7 m off its west wall, the first corner
 * where they cross, 12.0 m along the facade and a rectangle 6.0 m deep. Facade and wall are
 * ring 5 of DEBE01YYK000017e's ground surface, in EPSG:25833.
 */
function drawnAnnex(): Vec2[] {
  const along = (azimuth: number): Vec2 => [
    Math.sin((azimuth * Math.PI) / 180),
    Math.cos((azimuth * Math.PI) / 180),
  ];
  const facade = { at: [392403.1, 5819857.91] as Vec2, dir: along(64.9) };
  const wall = { at: [392379.59, 5819866.71] as Vec2, dir: along(155.8) };
  const north: Vec2 = [-facade.dir[1], facade.dir[0]];
  const east: Vec2 = [-wall.dir[1], wall.dir[0]];
  const onGuide: Vec2 = [facade.at[0] + 5.7 * north[0], facade.at[1] + 5.7 * north[1]];
  const offWall = (p: Vec2) => (p[0] - wall.at[0]) * east[0] + (p[1] - wall.at[1]) * east[1];
  const s = (22.7 - offWall(onGuide)) / (facade.dir[0] * east[0] + facade.dir[1] * east[1]);
  const sw: Vec2 = [onGuide[0] + s * facade.dir[0], onGuide[1] + s * facade.dir[1]];
  const move = (p: Vec2, d: Vec2, by: number): Vec2 => [p[0] + by * d[0], p[1] + by * d[1]];
  const se = move(sw, facade.dir, 12);
  return [sw, se, move(se, north, 6), move(sw, north, 6)];
}

interface Reply {
  readonly id: string;
  readonly changeSet: { readonly id: string; readonly status: string };
  readonly findings: readonly unknown[];
  readonly features: readonly { readonly objectid: string; readonly name?: string }[];
  readonly created: readonly string[];
}

describe.skipIf(!configured)("the Berlin Mitte case", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;
  let profile: Profile;
  let check: string;

  /** The case's check (check.sql): each step's status, in order. */
  const steps = async () =>
    (await tx.query<{ Status: string }>(check)).rows.map((r) => r.Status).join(" ");

  beforeAll(async () => {
    pool = new pg.Pool();
    tx = await pool.connect();
    await tx.query("begin");
    const registry = await loadRegistry(tx);
    const file = new URL("../../../profiles/example-lod2.json", import.meta.url);
    const parsed = parseProfile(JSON.parse(await readFile(file, "utf8")), registry);
    if (!parsed.ok) throw new Error(parsed.error.join(" "));
    profile = parsed.value;
    check = await readFile(new URL("check.sql", CASE), "utf8");
  });
  afterAll(async () => {
    await tx?.query("rollback");
    tx?.release();
    await pool?.end();
  });

  it("finds, corrects from the survey, draws the annex, and the check says done", async (ctx) => {
    const loaded = await tx.query("select 1 from citydb.feature where objectid = $1", [PART]);
    if (loaded.rowCount === 0) ctx.skip();
    // The assignment starts from the case as loaded. A dev database that also serves the
    // editor may already show terrain layers, added by trying it: they are retired here, in
    // the transaction the test rolls back.
    for (const layer of await listTerrains(tx)) await retireTerrain(tx, layer.id, "Case setup");
    expect(await steps()).toBe(
      "done to do to do to do to do to do to do to do to do to do to do to do to do",
    );

    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile,
      transact: savepointTransact(tx),
      // Own prefix and person: database tests run in parallel transactions (see m2-exit).
      newId: () => `00000000-0000-4000-8009-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 6, 10, ids)),
      groundUnder: async (outlines) =>
        joinGround(await Promise.all(outlines.map((o) => groundAlongOutline(tx, o, 25833)))),
    });
    const store = {
      registry,
      srid: 25833,
      profile,
      reproject: (points, srid) => reprojectPlan(tx, points, srid),
      groundIn: (box) => groundIn(tx, box),
      findFeatures: (query, page) => findFeatures(tx, registry, query, page),
      checkGeometry: async (objectid) => {
        const tree = await readGeometryTree(tx, objectid);
        return tree === undefined ? undefined : checkGeometry(tree);
      },
    } as Partial<ReadStore> as ReadStore;
    const terrains = {
      databaseSrid: 25833,
      knownSrid: (srid) => knownSrid(tx, srid),
      add: (terrain) => addTerrain(tx, terrain),
      ground: (points) => groundAlongOutline(tx, points, 25833),
    } as Partial<TerrainStore> as TerrainStore;
    const app = createApp({
      version: "test",
      store,
      editing,
      terrains,
      identify: () => "Tina Trainee",
      newId: () => "case-annex",
    });
    const post = async (path: string, body: unknown = {}) => {
      const response = await app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(response.status, path).toBe(200);
      return (await response.json()) as Reply;
    };

    // Find the court by part of its name, then by its function.
    const named = await post("/features/find", { text: "Landgericht" });
    expect(named.features.map((f) => f.objectid)).toContain(COURT);
    const byFunction = await post("/features/find", {
      className: "bldg:Building",
      where: [{ property: "bldg:function", op: "=", value: "31001_3015" }],
    });
    expect(byFunction.features.map((f) => f.objectid)).toContain(COURT);

    // Its shape as the tile has it: five folded surfaces and a gap in one part's solid, none
    // on the part the survey corrects (roadmap R5, the tutorial's step 1).
    const checked = async (objectid: string) =>
      (await (await app.request(`/geometry-check?objectid=${objectid}`)).json()) as GeometryCheck;
    const shape = await checked(COURT);
    expect(shape.polygons).toBe(110);
    expect(shape.findings.map((f) => f.details.val3dityCode).sort()).toEqual([
      204, 204, 204, 204, 204, 302,
    ]);
    const gap = shape.findings.find((f) => f.details.val3dityCode === 302);
    expect([gap?.objectid, gap?.at.length]).toEqual([GAPPED, 3]);
    expect((await checked(PART)).findings).toEqual([]);

    // A colleague's draft from an older register, open before the trainee commits (load.sh).
    const colleague = parseDraft(JSON.parse(await readFile(new URL("draft.json", CASE), "utf8")));
    if (!colleague.ok) throw new Error(colleague.error);
    const opened = await openDraft(editing, colleague.value);
    if (!opened.ok) throw new Error(opened.error);
    const register = opened.value.id;
    expect((await openDraft(editing, colleague.value)).ok && opened.value.opened).toBe(true);

    // Corrections from the survey, in one change set sourced from it.
    const survey = await post("/sources", {
      kind: "survey",
      title: "Survey of the Littenstraße court, 2026",
      capturedAt: "2026-11-20",
      crs: "EPSG:4326",
      accuracyMeters: 0.05,
    });
    const corrections = (
      await post("/change-sets", { intent: "Court corrections from the 2026 survey" })
    ).changeSet.id;
    await post(`/change-sets/${corrections}/sources`, { sourceId: survey.id });
    await post(`/change-sets/${corrections}/operations`, {
      name: "set-property",
      params: {
        objectids: [PART],
        property: "bldg:roofType",
        values: [{ type: "core:Code", value: "3100" }],
      },
    });
    await post(`/change-sets/${corrections}/operations`, {
      name: "set-property",
      params: {
        objectids: [COURT],
        property: "bldg:storeysAboveGround",
        values: [{ type: "core:Integer", value: 5 }],
      },
    });
    // The part's roof from the survey with the roof tool (ADR-0017): a gable over its footprint.
    const { rows: part } = await tx.query<{ id: string }>(
      "select id::text from citydb.feature where objectid = $1 and termination_date is null",
      [PART],
    );
    const read = readPart((await containedSurfaces(tx, Number(part[0]?.id))) ?? []);
    if (!read.ok) throw new Error(JSON.stringify(read.problems));
    let fresh = 0;
    const gable = correctRoof({
      objectid: PART,
      className: "bldg:BuildingPart",
      part: read.part,
      eavesHeight: 20.3,
      roof: { type: "gable", ridgeHeight: 29.2 },
      newId: () => `case-roof-${++fresh}`,
    });
    if (!gable.ok) throw new Error(JSON.stringify(gable.problems));
    await post(`/change-sets/${corrections}/operations`, {
      name: "reshape-feature",
      params: {
        feature: gable.feature,
        generator: { ...ROOF_CORRECTION, inputs: { roof: "gable", eaves: 20.3, ridge: 29.2 } },
      },
    });
    // The court's roof types are on its parts, as in all of Berlin's data: every part has one,
    // so the court is complete. The colleague's draft on the court is named, as a warning.
    const overlaps = (await post(`/change-sets/${corrections}/validate`)).findings;
    expect(overlaps).toEqual([
      expect.objectContaining({ ruleId: "concurrency.overlapping-draft", objectid: COURT }),
    ]);
    expect(await missingOf(tx, registry, profile, COURT)).toEqual([]);
    expect((await post(`/change-sets/${corrections}/commit`)).changeSet.status).toBe("committed");
    // The new gable is checked as stored too: still no defects on the part.
    expect((await checked(PART)).findings).toEqual([]);
    // The new version keeps the old one's row order: the inspector reads a height's parts in it.
    const heights = await tx.query<{ current: boolean; parts: string }>(
      `select f.termination_date is null as current, string_agg(c.name, ' ' order by c.id) as parts
         from citydb.feature f
         join citydb.property h on h.feature_id = f.id and h.name = 'height'
         join citydb.property c on c.parent_id = h.id
        where f.objectid = $1 group by f.id order by f.id`,
      [PART],
    );
    expect(heights.rows).toEqual([
      { current: false, parts: "value status lowReference highReference" },
      { current: true, parts: "value status lowReference highReference" },
    ]);

    // The colleague's draft compared: opened on no storeys, 5 committed since from the survey,
    // 4 proposed. The survey is newer and on site: the trainee discards the draft.
    const compared = await editing.comparison(register, "Tina Trainee");
    if (!compared.ok) throw new Error(compared.error);
    const [court] = compared.value.features;
    expect(court?.since?.changeSet?.intent).toBe("Court corrections from the 2026 survey");
    expect(court?.properties).toEqual([
      expect.objectContaining({
        property: "bldg:storeysAboveGround",
        opened: [],
        now: [expect.objectContaining({ value: "5" })],
      }),
    ]);
    expect(compared.value.proposedBy).toEqual([{ name: "Case colleague", kind: "person" }]);
    await post(`/change-sets/${register}/reject`);

    // The ground under the model: the trainee drops the case's DGM1 cut on the 3D view; the
    // editor reads it and sends its heights, the file's name and checksum.
    const tif = await readFile(new URL("dgm1/dgm1_392_5819.tif", CASE));
    const dgm1 = await readGeoTiff(new Uint8Array(tif));
    if (!dgm1.ok) throw new Error(dgm1.problem);
    const { grid } = dgm1;
    expect([grid.srid, grid.verticalSrid, grid.columns, grid.rows]).toEqual([
      25833, 7837, 1110, 1080,
    ]);
    const bytes = new DataView(new ArrayBuffer(grid.heights.length * 4));
    for (let i = 0; i < grid.heights.length; i++) {
      bytes.setFloat32(i * 4, grid.heights[i] as number, true);
    }
    const form = new FormData();
    form.set("heights", new Blob([bytes.buffer]), "heights.f32");
    form.set(
      "layer",
      JSON.stringify({
        name: "dgm1_392_5819",
        srid: grid.srid,
        verticalSrid: grid.verticalSrid,
        west: grid.west,
        north: grid.north,
        cellWidth: grid.cellWidth,
        cellHeight: grid.cellHeight,
        columns: grid.columns,
        rows: grid.rows,
        file: {
          name: "dgm1_392_5819.tif",
          sha256: createHash("sha256").update(tif).digest("hex"),
        },
      }),
    );
    expect((await app.request("/terrains", { method: "POST", body: form })).status).toBe(200);

    // The annex drawn from the survey's tape, in a draft of its own.
    const footprint = toFootprint(drawnAnnex());
    if (!footprint.ok) throw new Error(JSON.stringify(footprint.problems));
    // The editor reads the ground along the outline from the terrain and suggests its lowest.
    const ground = (await post("/terrains/ground", {
      points: footprint.footprint.points,
    })) as unknown as GroundReading;
    expect(ground.layer.name).toBe("dgm1_392_5819");
    const baseHeight = Number(ground.lowest.toFixed(2));
    const objectid = "case-annex";
    const drawn = buildBuilding({
      objectid,
      footprint: footprint.footprint,
      baseHeight,
      eavesHeight: 4.2,
      lod: 2,
      roof: { type: "flat" },
    });
    if (!drawn.ok) throw new Error(JSON.stringify(drawn.problems));
    const draft = (await post("/change-sets", { intent: "Court annex from the 2026 survey" }))
      .changeSet.id;
    await post(`/change-sets/${draft}/operations`, {
      name: "create-feature",
      params: {
        feature: drawn.feature,
        generator: {
          tool: "epsq-web building tool",
          version: "1",
          inputs: {
            footprint: footprint.footprint.points,
            baseHeight,
            eavesHeight: 4.2,
            roof: "flat",
            lod: 2,
          },
        },
      },
    });
    // The height from the terrain cites its file, as the editor does when it is kept.
    await post(`/change-sets/${draft}/sources`, { sourceId: ground.layer.sourceId });
    await post(`/change-sets/${draft}/sources`, { sourceId: survey.id });
    // The trainee gives its codes from the survey.
    for (const [property, value] of [
      ["bldg:function", "31001_3015"],
      ["bldg:roofType", "1000"],
    ]) {
      await post(`/change-sets/${draft}/operations`, {
        name: "set-property",
        params: { objectids: [objectid], property, values: [{ type: "core:Code", value }] },
      });
    }
    expect((await post(`/change-sets/${draft}/validate`)).findings).toEqual([]);
    expect((await post(`/change-sets/${draft}/commit`)).changeSet.status).toBe("committed");

    // A door and a window in the part's gable end, placed with the openings tool (ADR-0024)
    // where the survey taped them, from the wall's left end seen from the courtyard. The
    // trainee finds the part by its identifier.
    const byId = await post("/features/find", { text: PART });
    expect(byId.features.map((f) => f.objectid)).toEqual([PART]);
    const { rows: gabled } = await tx.query<{ id: string }>(
      "select id::text from citydb.feature where objectid = $1 and termination_date is null",
      [PART],
    );
    const shell = await featureShell(tx, Number(gabled[0]?.id));
    if (shell === undefined) throw new Error(`${PART} has no shell`);
    const door: Opening = {
      objectid: "case-door",
      kind: "door",
      offset: 1.5,
      sill: 0,
      width: 1.2,
      height: 2.4,
    };
    const window: Opening = {
      ...door,
      objectid: "case-window",
      kind: "window",
      sill: 3.6,
      height: 1.8,
    };
    const shaped = shapeOpenings({
      objectid: PART,
      className: "bldg:BuildingPart",
      shell,
      openings: new Map([[GABLE_END, [door, window]]]),
      newId: () => `case-opening-${++fresh}`,
    });
    if (!shaped.ok) throw new Error(JSON.stringify(shaped.problems));
    const openings = (
      await post("/change-sets", { intent: "Door and window from the 2026 survey" })
    ).changeSet.id;
    await post(`/change-sets/${openings}/sources`, { sourceId: survey.id });
    await post(`/change-sets/${openings}/operations`, {
      name: "reshape-feature",
      params: {
        feature: shaped.feature,
        generator: { ...OPENINGS, inputs: { opening: window.objectid } },
      },
    });
    expect((await post(`/change-sets/${openings}/validate`)).findings).toEqual([]);
    expect((await post(`/change-sets/${openings}/commit`)).changeSet.status).toBe("committed");

    // The survey's photo of the gable end laid on it by matched points (ADR-0022), then made a
    // texture as the editor makes one (ADR-0025): rectified over the wall's extent in its plane,
    // kept as an image derived from the photo, and laid in a theme by a change set. The points
    // go to the store in EPSG:4978, as the editor sends them.
    const photoBytes = await readFile(new URL("survey-2026/gable-end.jpg", CASE));
    // Each image point with its place on the wall, sent in EPSG:4978.
    const matched = async (pairs: readonly { readonly image: Vec2; readonly at: Vec3 }[]) => {
      const ecef = await transformBetween(
        tx,
        pairs.map((p) => p.at),
        "database",
        4978,
      );
      return pairs.map((p, i) => {
        const at = ecef[i];
        if (at === undefined) throw new Error("a point was not transformed");
        return { image: p.image, at };
      });
    };
    const photo = await addFacadeImage(tx, {
      name: "Gable end",
      surface: GABLE_END,
      mediaType: "image/jpeg",
      image: photoBytes,
      width: 1200,
      height: 1800,
      points: await matched(PHOTO_POINTS),
      source: {
        kind: "survey",
        title: "gable-end.jpg",
        checksum: `sha256:${createHash("sha256").update(photoBytes).digest("hex")}`,
      },
      person: "Tina Trainee",
    });
    const { rows: ring } = await tx.query<{ x: number; y: number; z: number }>(
      `select st_x(d.geom) as x, st_y(d.geom) as y, st_z(d.geom) as z
         from citydb.feature w
         join citydb.property p on p.feature_id = w.id and p.val_lod = '2'
         join citydb.geometry_data g on g.id = p.val_geometry_id
         cross join lateral st_dumppoints(g.geometry) d
        where w.objectid = $1 and w.termination_date is null`,
      [GABLE_END],
    );
    const corners = ring.map((r): Vec3 => [r.x, r.y, r.z]);
    // It faces north-east, onto the courtyard.
    const frame = planeFrameOf(corners, [0.77, 0.64, 0], [0, 0, 1]);
    if (frame === undefined) throw new Error("the gable end is not planar");
    const map = fitImageMap(
      PHOTO_POINTS.map((p) => ({ image: p.image, plane: onPlane(frame, p.at) })),
    );
    const box =
      map === undefined
        ? undefined
        : rectificationOf(
            map,
            corners.map((c) => onPlane(frame, c)),
            2048,
          );
    if (box === undefined) throw new Error("the photo does not place");
    const edges = rectifiedCorners(box);
    const rectified = await addFacadeImage(tx, {
      name: "Gable end, rectified",
      surface: GABLE_END,
      mediaType: "image/jpeg",
      // The editor's canvas resamples the photo; its bytes stand in for the result here.
      image: photoBytes,
      width: box.width,
      height: box.height,
      points: await matched(edges.map((c) => ({ image: c.image, at: offPlane(frame, c.plane) }))),
      source: {
        kind: "derived",
        title: "Gable-end-rectified.jpg",
        uri: `epsq:facade_image:${photo.id}`,
      },
      person: "Tina Trainee",
    });
    const textured = (
      await post("/change-sets", { intent: "Gable end photo from the 2026 survey" })
    ).changeSet.id;
    await post(`/change-sets/${textured}/sources`, { sourceId: rectified.source.id });
    await post(`/change-sets/${textured}/operations`, {
      name: "texture-surface",
      params: { objectid: GABLE_END, theme: "Facade photos", image: rectified.id },
    });
    expect((await post(`/change-sets/${textured}/validate`)).findings).toEqual([]);
    expect((await post(`/change-sets/${textured}/commit`)).changeSet.status).toBe("committed");

    expect(await steps()).toBe("done done done done done done done done done done done done done");
  }, 120_000);
});
